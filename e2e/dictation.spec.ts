import { expect, test, type Page } from "@playwright/test";

type SpeechMock = {
  starts: string[];
  stops: number;
  aborts: number;
  result: (segments: ReadonlyArray<readonly [string, boolean]>) => void;
  error: (error: string) => void;
  end: () => void;
};

type TestWindow = Window & { dictationMock: SpeechMock; submitCount: number };

async function mockSpeech(page: Page, mode: "standard" | "prefixed" | "unsupported") {
  await page.addInitScript((mode) => {
    const browser = window as unknown as TestWindow;
    browser.submitCount = 0;
    document.addEventListener("submit", () => browser.submitCount++, true);
    const mock: SpeechMock = {
      starts: [], stops: 0, aborts: 0, result: () => {}, error: () => {}, end: () => {},
    };
    browser.dictationMock = mock;
    class Recognition {
      lang = "";
      onresult?: (event: { results: unknown[] }) => void;
      onerror?: (event: { error: string }) => void;
      onend?: () => void;
      start() {
        mock.starts.push(this.lang);
        mock.result = (segments) => {
          this.onresult?.({
            results: segments.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })),
          });
        };
        mock.error = (error) => this.onerror?.({ error });
        mock.end = () => this.onend?.();
      }
      stop() {
        mock.stops++;
      }
      abort() {
        mock.aborts++;
        this.onerror?.({ error: "aborted" });
        this.onend?.();
      }
    }
    for (const name of ["SpeechRecognition", "webkitSpeechRecognition"]) {
      Reflect.deleteProperty(window, name);
    }
    if (mode !== "unsupported") {
      const name = mode === "standard" ? "SpeechRecognition" : "webkitSpeechRecognition";
      Object.defineProperty(window, name, { value: Recognition, configurable: true });
    }
  }, mode);
}

const surfaces = [
  {
    label: "Quick Add",
    url: "/planner",
    input: "Quick add task title",
    form: "form.quick-add",
    submit: "Add task",
    planner: true,
  },
  {
    label: "Study Support",
    url: "/",
    input: "Your message",
    form: "form.chat-form",
    submit: "Send message",
    planner: false,
  },
] as const;

for (const surface of surfaces) {
  test.describe(surface.label, () => {
    test("replaces at the caret and never submits on Stop, end or localized error", async ({ page }) => {
      await mockSpeech(page, surface.planner ? "standard" : "prefixed");
      const response = await page.goto(surface.url);
      expect(response?.headers()["permissions-policy"]).toContain("microphone=(self)");
      if (!surface.planner) await page.getByRole("checkbox", { name: /I agree/ }).check();
      const form = page.locator(surface.form);
      const draft = form.getByRole("textbox", { name: surface.input });
      const status = form.locator(".dictation-status");

      await draft.fill("Before replace after");
      await draft.evaluate((field: HTMLInputElement | HTMLTextAreaElement) => field.setSelectionRange(6, 14));
      await form.getByRole("button", { name: "Start dictation" }).click();
      await page.evaluate(() => (window as unknown as TestWindow).dictationMock.result([["from speech", false]]));
      await expect(draft).toHaveValue("Before from speech after");
      await form.getByRole("button", { name: "Stop dictation" }).click();
      expect(await page.evaluate(() => (window as unknown as TestWindow).dictationMock.stops)).toBe(1);
      expect(await page.evaluate(() => (window as unknown as TestWindow).submitCount)).toBe(0);

      await page.evaluate(() => {
        const mock = (window as unknown as TestWindow).dictationMock;
        mock.result([["from speech", true]]);
        mock.end();
      });
      await expect(draft).toBeFocused();
      await expect.poll(() => draft.evaluate(
        (field: HTMLInputElement | HTMLTextAreaElement) => [field.selectionStart, field.selectionEnd],
      )).toEqual([18, 18]);
      expect(await page.evaluate(() => (window as unknown as TestWindow).submitCount)).toBe(0);

      await form.getByRole("button", { name: "ไทย" }).click();
      await form.getByRole("button", { name: "เริ่มพิมพ์ด้วยเสียง" }).click();
      await page.evaluate(() => {
        const mock = (window as unknown as TestWindow).dictationMock;
        mock.error("no-speech");
        mock.end();
      });
      await expect(status).toHaveText("ไม่ได้ยินเสียงพูด ลองกดไมค์อีกครั้งหรือพิมพ์ต่อได้เลย");
      await expect(draft).toBeFocused();
      await expect(draft).toHaveValue("Before from speech after");
      expect(await page.evaluate(() => (window as unknown as TestWindow).submitCount)).toBe(0);
      expect(await page.evaluate(() => (window as unknown as TestWindow).dictationMock.starts)).toEqual(["en-US", "th-TH"]);
    });

    test("honors a Thai deep link and saves language changes across both surfaces", async ({ page }) => {
      await mockSpeech(page, "standard");
      await page.goto(surface.url + "?lang=th");
      const form = page.locator(surface.form);
      await expect(form.getByRole("button", { name: "ไทย" })).toHaveAttribute("aria-pressed", "true");
      await form.getByRole("button", { name: "EN", exact: true }).click();
      await form.getByRole("button", { name: "Start dictation" }).click();
      await page.evaluate(() => (window as unknown as TestWindow).dictationMock.end());
      await form.getByRole("button", { name: "ไทย" }).click();
      await form.getByRole("button", { name: "เริ่มพิมพ์ด้วยเสียง" }).click();
      expect(await page.evaluate(() => (window as unknown as TestWindow).dictationMock.starts)).toEqual(["en-US", "th-TH"]);
      expect(await page.evaluate(() => localStorage.getItem("daybreak_dictation_lang"))).toBe("th-TH");
      await page.reload();
      await expect(form.getByRole("button", { name: "ไทย" })).toHaveAttribute("aria-pressed", "true");
      const other = surface.planner ? surfaces[1] : surfaces[0];
      await page.goto(other.url);
      await expect(page.locator(other.form).getByRole("button", { name: "ไทย" })).toHaveAttribute("aria-pressed", "true");
    });

    test("keeps typing and explicit submission available when recognition is missing", async ({ page }) => {
      await mockSpeech(page, "unsupported");
      const sent: unknown[] = [];
      await page.route("**/api/chat", async (route) => {
        sent.push(route.request().postDataJSON());
        await route.fulfill({ status: 503, json: { error: "Test response" } });
      });
      await page.goto(surface.url);
      if (!surface.planner) await page.getByRole("checkbox", { name: /I agree/ }).check();
      const form = page.locator(surface.form);
      const draft = form.getByRole("textbox", { name: surface.input });
      const status = form.locator(".dictation-status");
      await expect(status).toHaveText("Dictation is unavailable in this browser. You can still type.");
      await expect(form.getByRole("button", { name: "Start dictation" })).toHaveCount(0);

      await draft.fill("Typed algebra notes");
      const handledImeEnter = await draft.evaluate((field) => !field.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter", bubbles: true, cancelable: true, isComposing: true,
      })));
      expect(handledImeEnter).toBe(true);
      expect(await page.evaluate(() => (window as unknown as TestWindow).submitCount)).toBe(0);

      if (!surface.planner) {
        await draft.press("End");
        await draft.press("Shift+Enter");
        await draft.press("N");
        await expect(draft).toHaveValue("Typed algebra notes\nN");
      }
      await form.getByRole("button", { name: surface.submit, exact: true }).click();
      if (surface.planner) {
        await expect(page.getByRole("heading", { name: "Typed algebra notes", exact: true })).toHaveCount(1);
      } else {
        await expect.poll(() => sent).toEqual([expect.objectContaining({
          consent: true,
          messages: [expect.objectContaining({ parts: [{ type: "text", text: "Typed algebra notes\nN" }] })],
        })]);
      }
      expect(await page.evaluate(() => (window as unknown as TestWindow).submitCount)).toBe(1);
    });
  });
}

test("Quick Add aborts recognition when leaving its Planner route", async ({ page }) => {
  await mockSpeech(page, "standard");
  await page.goto("/planner");
  await page.getByRole("button", { name: "Start dictation" }).click();
  await page.getByRole("link", { name: "Focus", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Focus" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as TestWindow).dictationMock.aborts)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as TestWindow).submitCount)).toBe(0);
});
