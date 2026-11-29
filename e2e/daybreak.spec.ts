import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const plannerRoutes = [
  { hash: "#today", heading: "Today" },
  { hash: "#tasks", heading: "Tasks" },
  { hash: "#subjects", heading: "Subjects" },
  { hash: "#focus", heading: "Focus" },
  { hash: "#settings", heading: "Settings" },
] as const;

type NoiseLog = { errors: string[] };

function attachNoiseGate(page: Page): NoiseLog {
  const log: NoiseLog = { errors: [] };
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" || /hydration|did not match|Hydration failed/i.test(text)) {
      log.errors.push(`console: ${text}`);
    }
  });
  page.on("pageerror", (error) => {
    log.errors.push(`pageerror: ${error.message}`);
  });
  page.on("requestfailed", (request) => {
    if (request.failure()?.errorText !== "net::ERR_ABORTED") log.errors.push(`requestfailed: ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) log.errors.push(`network: ${response.status()} ${response.url()}`);
  });
  return log;
}

async function installClsProbe(page: Page) {
  await page.addInitScript(() => {
    const target = window as Window & { __cls?: number };
    target.__cls = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
        if (!shift.hadRecentInput) target.__cls = (target.__cls ?? 0) + (shift.value ?? 0);
      }
    });
    observer.observe({ type: "layout-shift", buffered: true });
  });
}

async function openPlanner(page: Page, hash = "#today") {
  await page.goto(`/planner/index.html${hash}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

async function assertNoHorizontalOverflow(page: Page) {
  const stable = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const offenders = stable ? [] : await page.evaluate(() => [...document.querySelectorAll("body *")].filter(node=> {
    const rect=node.getBoundingClientRect();return rect.width>0 && rect.right>innerWidth+1 && getComputedStyle(node).position!=="fixed";
  }).map(node=>`${node.tagName}.${node.className}: ${Math.round(node.getBoundingClientRect().right)}`).slice(0,12));
  expect(stable,offenders.join("\n")).toBe(true);
}

async function assertCls(page: Page) {
  await expect.poll(async () => page.evaluate(() => (window as Window & { __cls?: number }).__cls ?? 0)).toBeLessThan(0.02);
}

function isMobile(info: TestInfo) {
  return info.project.name === "mobile";
}

test.beforeEach(async ({ page }) => {
  const log = attachNoiseGate(page);
  await installClsProbe(page);
  (page as Page & { __noise?: NoiseLog }).__noise = log;
});

test.afterEach(async ({ page }) => {
  const log = (page as Page & { __noise?: NoiseLog }).__noise;
  expect(log?.errors ?? [], log?.errors.join("\n")).toEqual([]);
});

test.describe("runtime cleanliness and layout", () => {
  test("study support hydrates without console, network, or layout faults", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Study support" })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await assertCls(page);
  });

  for (const route of plannerRoutes) {
    test(`${route.heading} stays within the viewport`, async ({ page }) => {
      await openPlanner(page, route.hash);
      await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await assertCls(page);
    });
  }
});

test.describe("courses, notes, and persistence", () => {
  test("creates, edits, and deletes a course and keeps it in IndexedDB across reload", async ({ page }) => {
    const course = "Linear Algebra";
    const renamed = "Linear Algebra II";
    const notes = `café — "quotes" <>& 日本語`;

    await openPlanner(page, "#subjects");
    await page.getByRole("button", { name: "Add subject" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add a subject" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Subject name").fill(course);
    await dialog.getByLabel("Notes").fill(notes);
    await dialog.getByRole("button", { name: "Create subject" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(course, { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Subjects" })).toBeVisible();
    await expect(page.getByText(course, { exact: true })).toBeVisible();
    const stored = await page.evaluate(async (name) => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("daybreak");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      return new Promise<boolean>((resolve, reject) => {
        const transaction = database.transaction("subjects", "readonly");
        const request = transaction.objectStore("subjects").getAll();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const subjects = request.result as Array<{ name: string; notes?: string }>;
          resolve(subjects.some((subject) => subject.name === name && subject.notes?.includes("日本語")));
        };
      });
    }, course);
    expect(stored).toBe(true);

    await page.getByRole("button", { name: "Edit" }).click();
    const edit = page.getByRole("dialog", { name: "Edit subject" });
    await expect(edit.getByLabel("Notes")).toHaveValue(notes);
    await edit.getByLabel("Subject name").fill(renamed);
    await edit.getByRole("button", { name: "Save subject" }).click();
    await expect(edit).toBeHidden();
    await page.reload();
    await expect(page.getByText(renamed, { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Delete" }).click();
    const confirm = page.getByRole("dialog", { name: "Delete this subject?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Delete subject" }).click();
    await expect(page.getByText(renamed)).toHaveCount(0);
    expect(await page.evaluate(async () => {
      const { getSubjects } = await import(/* webpackIgnore: true */ String("/planner/js/db/repositories/subjects.js"));
      return (await getSubjects()).map((subject: {name: string}) => subject.name);
    })).not.toContain(renamed);
    await page.reload();
    await expect(page.getByText(renamed)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "One course is a useful start." })).toBeVisible();
  });

  test("rejects an empty course name and an empty task title", async ({ page }) => {
    await openPlanner(page, "#subjects");
    await page.getByRole("button", { name: "Add subject" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add a subject" });
    await dialog.getByLabel("Subject name").fill("   ");
    await dialog.getByRole("button", { name: "Create subject" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Enter a subject name.");
    await expect(dialog.getByLabel("Subject name")).toBeFocused();
    await page.keyboard.press("Escape");

    await page.getByRole("link", { name: "Tasks" }).click();
    const quickAdd = page.getByRole("form", { name: "Quick add a task" });
    await quickAdd.getByLabel("Quick add task title").fill("   ");
    await quickAdd.getByRole("button", { name: "Add task" }).click();
    await expect(quickAdd.getByRole("status")).toHaveText("Add a task title before saving.");
  });

  test("saves task notes with edge-case characters and restores them after reload", async ({ page }) => {
    const title = "Read chapter 4";
    const notes = "A & B <script>alert(1)</script> \"quotes\" —  café";

    await openPlanner(page, "#tasks");
    const quickAdd = page.getByRole("form", { name: "Quick add a task" });
    await quickAdd.getByLabel("Quick add task title").fill(title);
    await quickAdd.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("heading", { level: 3, name: title })).toBeVisible();

    await page.getByRole("button", { name: "Edit" }).click();
    const sheet = page.getByRole("dialog", { name: "Edit task" });
    await sheet.getByLabel("Notes").fill(notes);
    await sheet.getByRole("button", { name: "Save changes" }).click();
    await expect(sheet.getByText("Saved", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();

    await page.reload();
    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByRole("dialog", { name: "Edit task" }).getByLabel("Notes")).toHaveValue(notes);
  });
});

test.describe("focus timer", () => {
  test("starts, pauses, resumes, cancels, and completes against a frozen clock", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-11-24T08:00:00") });
    await openPlanner(page, "#focus");
    const display = page.getByLabel(/minutes remaining/);
    await page.getByLabel("Focus duration in minutes").fill("1");
    await expect(display).toHaveText("01:00");
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();

    await page.clock.fastForward(5_000);
    await expect(display).toHaveText("00:55");

    await page.getByRole("button", { name: "Pause" }).click();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Paused" })).toBeVisible();
    await page.clock.fastForward(30_000);
    await expect(display).toHaveText("00:55");

    await page.getByRole("button", { name: "Resume" }).click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await page.clock.fastForward(5_000);
    await expect(display).toHaveText("00:50");

    await page.getByRole("button", { name: "Cancel" }).click();
    const confirm = page.getByRole("dialog", { name: "Cancel this session?" });
    await confirm.getByRole("button", { name: "Cancel session" }).click();
    await expect(page.getByRole("button", { name: "Start focus" })).toBeVisible();

    await page.getByLabel("Focus duration in minutes").fill("1");
    await page.getByRole("button", { name: "Start focus" }).click();
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
    await page.clock.fastForward(61_000);
    await expect(page.getByRole("button", { name: "Start focus" })).toBeVisible();
    await expect(page.getByText("Focus session complete.")).toBeVisible();
  });
});

test.describe("accessibility and keyboard", () => {
  test("primary views and the course dialog have no WCAG 2.1 AA violations", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Study support" })).toBeVisible();
    await expect((await analyze(page)).violations).toEqual([]);

    for (const route of plannerRoutes) {
      await openPlanner(page, route.hash);
      await expect((await analyze(page)).violations).toEqual([]);
    }

    await page.getByRole("link", { name: "Subjects" }).click();
    await page.getByRole("button", { name: "Add subject" }).first().click();
    await expect(page.getByRole("dialog", { name: "Add a subject" })).toBeVisible();
    await expect((await analyze(page)).violations).toEqual([]);
  });

  test("tab order shows focus outlines and the course dialog traps then restores focus", async ({ page }) => {
    await openPlanner(page, "#subjects");
    const opener = page.getByRole("button", { name: "Add subject" }).first();
    await opener.focus();
    await expect(opener).toBeFocused();
    const openerOutline = await outlineStyle(opener);
    expect(openerOutline).not.toBe("none");

    await page.keyboard.press("Shift+Tab");
    const previous = page.locator(":focus");
    await expect(previous).toBeFocused();
    expect(await outlineStyle(previous)).not.toBe("none");
    await page.keyboard.press("Tab");
    await expect(opener).toBeFocused();

    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Add a subject" });
    await expect(dialog.getByLabel("Subject name")).toBeFocused();
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() => {
        const active = document.activeElement;
        const dialogNode = document.querySelector("#edit-sheet");
        return Boolean(active && dialogNode?.contains(active));
      });
      expect(inside).toBe(true);
      expect(await outlineStyle(page.locator(":focus"))).not.toBe("none");
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("mobile touch targets meet the minimum size or clearance", async ({ page }, info) => {
    test.skip(!isMobile(info), "Touch target audit runs on the 375px mobile project.");
    const routes = ["/", ...plannerRoutes.map((route) => `/planner/index.html${route.hash}`)];
    for (const route of routes) {
      await page.goto(route);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      if (route.includes("#subjects")) {
        await page.getByRole("button", { name: "Add subject" }).first().click();
        await expect(page.getByRole("dialog")).toBeVisible();
      }
      const offenders = await page.evaluate(() => {
        const selector = "a, button, input, select, textarea, summary, [role='button']";
        const nodes = [...document.querySelectorAll(selector)].filter((node) => {
          if (!(node instanceof HTMLElement)) return false;
          if (node.closest(".visually-hidden") || node.classList.contains("visually-hidden")) return false;
          if (node.hidden || node.getAttribute("aria-hidden") === "true") return false;
          const style = getComputedStyle(node);
          if (style.display === "none" || style.visibility === "hidden") return false;
          const box = node.getBoundingClientRect();
          if (box.width < 2 || box.height < 2) return false;
          const meets = box.width >= 44 && box.height >= 44;
          if (meets) return false;
          const spacious = box.width >= 36 && box.height >= 36 && hasClearance(node, box, 8);
          return !spacious;
        });
        return nodes.slice(0, 8).map((node) => {
          const box = node.getBoundingClientRect();
          const name = (node.getAttribute("aria-label") || node.textContent || node.tagName).trim().slice(0, 80);
          return `${node.tagName.toLowerCase()} "${name}" ${Math.round(box.width)}x${Math.round(box.height)}`;
        });

        function hasClearance(node: Element, box: DOMRect, gap: number) {
          const others = [...document.querySelectorAll(selector)].filter((other) => other !== node);
          return others.every((other) => {
            if (!(other instanceof HTMLElement) || other.hidden) return true;
            const style = getComputedStyle(other);
            if (style.display === "none" || style.visibility === "hidden") return true;
            const next = other.getBoundingClientRect();
            if (next.width < 2 || next.height < 2) return true;
            const separated = next.right <= box.left - gap || next.left >= box.right + gap || next.bottom <= box.top - gap || next.top >= box.bottom + gap;
            const contains = next.left <= box.left && next.right >= box.right && next.top <= box.top && next.bottom >= box.bottom;
            return separated || contains;
          });
        }
      });
      expect(offenders, offenders.join("\n")).toEqual([]);
    }
  });
});

function analyze(page: Page) {
  return new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
}

async function outlineStyle(locator: ReturnType<Page["locator"]>) {
  return locator.evaluate((node) => getComputedStyle(node).outlineStyle);
}


test.describe("student promise and recovery regressions", () => {
  test("submitted title errors survive the pending preview and clear after correction", async ({ page }) => {
    await page.clock.install();
    await openPlanner(page, "#tasks");
    const form = page.getByRole("form", {name: "Quick add a task"});
    for (const title of ["", "   "]) {
      await form.getByLabel("Quick add task title").fill(title);
      await form.getByRole("button", {name: "Add task", exact:true}).click();
      await page.clock.fastForward(200);
      await expect(form.getByRole("status")).toHaveText("Add a task title before saving.");
      await expect(form.getByLabel("Quick add task title")).toHaveAttribute("aria-invalid", "true");
    }
    await form.getByLabel("Quick add task title").fill("Review eigenvectors");
    await page.clock.fastForward(200);
    await expect(form.getByRole("status")).toBeHidden();
    await form.getByRole("button", {name: "Add task", exact:true}).click();
    await expect(page.getByRole("heading", {name: "Review eigenvectors",exact:true})).toBeVisible();
  });

  test("one recommended task and primary start action fit above the mobile dock", async ({ page }, info) => {
    await openPlanner(page, "#tasks");
    const form = page.getByRole("form", {name: "Quick add a task"});
    await form.getByLabel("Quick add task title").fill("Review eigenvectors today 30m !high");
    await form.getByRole("button", {name:"Add task",exact:true}).click();
    await page.getByRole("link", {name:"Today",exact:true}).click();
    const card = page.getByRole("region", {name:"Review eigenvectors"});
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", {name:"Start focus",exact:true})).toBeVisible();
    const dismiss = page.getByRole("button",{name:"Dismiss message",exact:true});
    if(await dismiss.isVisible()) await dismiss.click();
    await expect(page.locator(".screen-title")).toHaveCSS("opacity","1");
    const widths = isMobile(info) ? [375,390,430] : [info.project.use.viewport!.width];
    for (const width of widths) {
      await page.setViewportSize({width,height:812});
      await assertNoHorizontalOverflow(page);
      const bounds = await card.getByRole("button", {name:"Start focus",exact:true}).boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.y).toBeGreaterThanOrEqual(0);
      expect(bounds!.y+bounds!.height).toBeLessThan(724);
      expect(await card.locator(".button-primary").count()).toBe(1);
      await page.screenshot({path:info.outputPath(`next-step-${width}.png`)});
    }
    await card.getByRole("button", {name:"Start focus",exact:true}).click();
    await expect(page.getByRole("button", {name:"Pause",exact:true})).toBeVisible();
    await expect(page.locator("#focus-title")).toHaveText("Review eigenvectors");
    await page.getByRole("button", {name:"Pause",exact:true}).click();
    await expect(page.getByRole("button", {name:"Resume",exact:true})).toBeVisible();
  });

  test("timer counts elapsed time across route changes and keeps pauses after reload", async ({ page, context }) => {
    await page.clock.install({time:new Date("2026-11-24T08:00:00")});
    await openPlanner(page,"#focus");
    await page.getByLabel("Focus duration in minutes").fill("1");
    await page.getByRole("button",{name:"Start focus",exact:true}).click();
    await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
    await page.clock.fastForward(5000);
    await page.getByRole("link",{name:"Tasks",exact:true}).click();
    await page.clock.fastForward(10000);
    await page.getByRole("link",{name:"Focus",exact:true}).click();
    await expect(page.getByLabel(/minutes remaining/)).toHaveText("00:45");
    await page.getByRole("button",{name:"Pause",exact:true}).click();
    await expect(page.getByRole("button",{name:"Resume",exact:true})).toBeVisible();
    const peer = await context.newPage();
    const peerNoise = attachNoiseGate(peer);
    await peer.clock.install({time:await page.evaluate(()=>Date.now())});
    await openPlanner(peer,"#focus");
    await expect(peer.getByRole("button",{name:"Resume",exact:true})).toBeVisible();
    await page.clock.fastForward(30000);
    await peer.clock.fastForward(30000);
    await expect(peer.getByLabel(/minutes remaining/)).toHaveText("00:45");
    expect(peerNoise.errors).toEqual([]);
    await peer.close();
    await page.bringToFront();
    await page.reload();
    await expect(page.getByRole("button",{name:"Resume",exact:true})).toBeVisible();
    await expect(page.getByLabel(/minutes remaining/)).toHaveText("00:45");
    await page.getByRole("button",{name:"Resume",exact:true}).click();
    await expect(page.getByRole("button",{name:"Pause",exact:true})).toBeVisible();
    await page.clock.fastForward(46000);
    await expect(page.getByRole("button",{name:"Start focus",exact:true})).toBeVisible();
    expect(await page.evaluate(async()=> {
      const {getSessions}=await import(String("/planner/js/db/repositories/sessions.js"));
      return (await getSessions()).filter((s:{outcome:string})=>s.outcome==="completed").length;
    })).toBe(1);
  });

  test("focus audio starts on the Play gesture and stops on navigation", async ({ page }) => {
    await page.addInitScript(()=> {
      const NativeAudioContext=window.AudioContext;
      const contexts: AudioContext[]=[];
      (window as any).__audioContexts=contexts;
      (window as any).__audioGestures=[];
      window.AudioContext=class extends NativeAudioContext {
        constructor(options?:AudioContextOptions) {super(options);contexts.push(this);}
        resume() {(window as any).__audioGestures.push(navigator.userActivation.isActive);return super.resume();}
      };
    });
    await openPlanner(page,"#focus");
    await page.locator(".focus-audio summary").click();
    await expect(page.getByRole("button",{name:"Play focus sound",exact:true})).toBeVisible();
    expect(await page.evaluate(()=>(window as any).__audioContexts.length)).toBe(0);
    for(const mode of ["ambient","pink","brown"]) {
      await page.getByLabel("Sound",{exact:true}).selectOption(mode);
      await page.getByRole("button",{name:"Play focus sound",exact:true}).click();
      await expect(page.getByRole("button",{name:"Stop focus sound",exact:true})).toBeVisible();
      expect(await page.evaluate(()=>(window as any).__audioContexts[0].state)).toBe("running");
      expect(await page.evaluate(()=>(window as any).__audioGestures.every(Boolean))).toBe(true);
      await page.getByRole("button",{name:"Stop focus sound",exact:true}).click();
    }
    await page.getByRole("button",{name:"Play focus sound",exact:true}).click();
    await page.getByRole("link",{name:"Tasks",exact:true}).click();
    expect(await page.evaluate(async()=> {
      const audio=await import(String("/planner/js/services/focus-audio.js"));
      return audio.isFocusAudioPlaying();
    })).toBe(false);
  });

  test("backup round trip preserves task notes and rejects invalid imports", async ({ page }) => {
    await openPlanner(page,"#tasks");
    const form=page.getByRole("form",{name:"Quick add a task"});
    await form.getByLabel("Quick add task title").fill("Back up this task today 30m");
    await form.getByRole("button",{name:"Add task",exact:true}).click();
    await page.getByRole("button",{name:"Edit",exact:true}).click();
    await page.getByLabel("Notes",{exact:true}).fill("café — 日本語 <>&");
    await page.getByRole("button",{name:"Save changes",exact:true}).click();
    await expect(page.getByText("Saved",{exact:true})).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("link",{name:"Settings",exact:true}).click();
    const downloadPromise=page.waitForEvent("download");
    await page.getByRole("button",{name:"Export JSON",exact:true}).click();
    const download=await downloadPromise;
    const payload=await readFile((await download.path())!,"utf8");
    const backup=JSON.parse(payload);
    expect(backup.tasks[0].notes).toBe("café — 日本語 <>&");
    await page.locator("[data-import-file]").setInputFiles({name:"invalid.json",mimeType:"application/json",buffer:Buffer.from("{invalid")});
    await expect(page.getByText("This file is not valid JSON. Nothing has been imported.")).toBeVisible();
    await page.locator("[data-import-file]").setInputFiles({name:"sample.json",mimeType:"application/json",buffer:Buffer.from(payload)});
    await page.getByRole("button",{name:"Replace planner with this backup",exact:true}).click();
    await page.getByRole("dialog",{name:"Replace your planner data?"}).getByRole("button",{name:"Replace data",exact:true}).click();
    await expect(page.getByText("Backup imported.",{exact:true})).toBeVisible();
    await page.reload();
    await page.getByRole("link",{name:"Tasks",exact:true}).click();
    await page.getByRole("button",{name:"Edit",exact:true}).click();
    await expect(page.getByLabel("Notes",{exact:true})).toHaveValue("café — 日本語 <>&");
  });

  test("the browser domain and storage suite passes in its isolated database",async({page})=> {
    await page.goto("/planner/tests/index.html");
    await expect(page.locator("#summary")).toContainText("Test summary:");
    expect(await page.locator("#results .fail").allTextContents()).toEqual([]);
    await expect(page.locator("#summary")).toHaveClass("pass");
  });
});


test("larger text and dark appearance preserve navigation and controls", async ({page})=> {
  await openPlanner(page,"#settings");
  await page.getByLabel("Color theme",{exact:true}).selectOption("dark");
  await page.reload();
  await expect(page.getByLabel("Color theme",{exact:true})).toHaveValue("dark");
  await page.addStyleTag({content:"html {font-size:200%;}"});
  for(const route of plannerRoutes) {
    await page.getByRole("link",{name:route.heading,exact:true}).click();
    await expect(page.getByRole("heading",{level:1,name:route.heading})).toBeVisible();
    await assertNoHorizontalOverflow(page);
  }
});


test("task pin, completion, filters, undo and Recently deleted preserve the task", async({page})=> {
  const title="Practice induction";
  await openPlanner(page,"#tasks");
  const form=page.getByRole("form",{name:"Quick add a task"});
  await form.getByLabel("Quick add task title").fill(title+" today 30m !high");
  await form.getByRole("button",{name:"Add task",exact:true}).click();
  await expect(page.getByRole("heading",{name:title,exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Pin task",exact:true}).click();
  await expect(page.getByRole("button",{name:"Unpin task",exact:true})).toBeVisible();
  await page.getByRole("button",{name:`Mark ${title} as done`,exact:true}).click();
  await expect(page.getByText("Task completed.",{exact:true})).toBeVisible();
  await page.getByLabel("Filter by status",{exact:true}).selectOption("done");
  await expect(page.getByRole("heading",{name:title,exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Filter by status",{exact:true})).toHaveValue("done");
  await expect(page.getByRole("button",{name:`Mark ${title} as not done`,exact:true})).toBeVisible();
  await page.getByLabel("Filter by status",{exact:true}).selectOption("");
  await page.getByRole("button",{name:`Mark ${title} as not done`,exact:true}).click();
  await expect(page.getByText("Task reopened.",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Delete",exact:true}).click();
  await expect(page.getByText("Task moved to Recently deleted.",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Undo",exact:true}).click();
  await expect(page.getByRole("heading",{name:title,exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Delete",exact:true}).click();
  await expect(page.getByText("Task moved to Recently deleted.",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Settings",exact:true}).click();
  await page.getByRole("button",{name:"Restore",exact:true}).click();
  await expect(page.getByText("Task restored.",{exact:true})).toBeVisible();
  await page.reload();
  await page.getByRole("link",{name:"Tasks",exact:true}).click();
  await expect(page.getByRole("heading",{name:title,exact:true})).toBeVisible();
  await expect((await analyze(page)).violations).toEqual([]);
});

test("quick-add subject chips, archive, restore and linked course deletion keep coursework",async({page})=> {
  await openPlanner(page,"#tasks");
  const form=page.getByRole("form",{name:"Quick add a task"});
  await form.getByLabel("Quick add task title").fill("Prove a theorem #Algebra today 30m");
  await form.getByRole("button",{name:/Create subject.*Algebra/}).click();
  await expect(page.getByText("Subject “Algebra” created.",{exact:true})).toBeVisible();
  await form.getByRole("button",{name:"Add task",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Prove a theorem",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Subjects",exact:true}).click();
  await page.getByRole("button",{name:"Archive",exact:true}).click();
  await expect(page.getByRole("button",{name:"Restore",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Restore",exact:true}).click();
  await expect(page.getByRole("button",{name:"Archive",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Delete",exact:true}).click();
  await page.getByRole("dialog",{name:"This subject has tasks",exact:true}).getByRole("button",{name:"Move tasks to No subject",exact:true}).click();
  await expect(page.getByText("Algebra",{exact:true})).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Algebra",{exact:true})).toHaveCount(0);
  await page.getByRole("link",{name:"Tasks",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Prove a theorem",exact:true})).toBeVisible();
  await expect(page.getByText("No subject",{exact:true})).toBeVisible();
});
