import assert from "node:assert/strict";
import { test } from "node:test";
import { createDictationController, dictationCopy } from "../public/planner/js/dictation.js";

const result = (transcript, isFinal = true) => Object.assign([{ transcript }], { isFinal });

function setup() {
  const instances = [];
  const writes = [];
  const carets = [];
  const statuses = [];
  class Recognition {
    constructor() {
      instances.push(this);
    }
    start() {
      this.startLocale = this.lang;
    }
    stop() {
      this.stopCalls = (this.stopCalls ?? 0) + 1;
    }
    abort() {
      this.aborted = true;
      this.onerror({ error: "aborted" });
      this.onend();
    }
  }
  const controller = createDictationController({
    Recognition,
    writeText: (value) => writes.push(value),
    restoreFocus: (caret) => carets.push(caret),
    onStatus: (status) => statuses.push(status),
  });
  return { controller, instances, writes, carets, statuses };
}

test("rebuilds interim text at the caret, replacing a selection and preserving the suffix", () => {
  const { controller, instances, writes, carets } = setup();
  controller.start({ value: "Before old after", start: 6, end: 10 }, "en-US");
  const [speech] = instances;
  speech.onresult({ results: [result("first", false)] });
  speech.onresult({ results: [result("first draft", false)] });
  speech.onresult({ results: [result("final draft")] });
  speech.onend();
  assert.deepEqual(writes, ["Before first after", "Before first draft after", "Before final draft after"]);
  assert.deepEqual(carets, [18]);
});

test("removes cumulative and overlapping Android segments while retaining new words", () => {
  const { controller, instances, writes } = setup();
  controller.start({ value: "" }, "en-US");
  const [speech] = instances;
  speech.onresult({ results: [result("read"), result("read", false)] });
  speech.onresult({ results: [result("read chapter four")] });
  speech.onresult({
    results: [
      result("read chapter four"),
      result("read chapter four"),
      result("read chapter four by Friday"),
      result("by Friday at six"),
      result("at six tonight", false),
    ],
  });
  assert.deepEqual(writes, ["read", "read chapter four", "read chapter four by Friday at six tonight"]);
});

test("deduplicates cumulative unspaced Thai results", () => {
  const { controller, instances, writes } = setup();
  controller.start({ value: "" }, "th-TH");
  instances[0].onresult({
    results: [result("ทำการบ้าน"), result("ทำการบ้านส่งวันศุกร์")],
  });
  assert.deepEqual(writes, ["ทำการบ้านส่งวันศุกร์"]);
});

test("binds the selected locale before each start and guards double start and stop", () => {
  const { controller, instances, statuses } = setup();
  controller.start({ value: "" }, "en-US");
  controller.start({ value: "" }, "th-TH");
  assert.equal(instances.length, 1);
  assert.equal(instances[0].startLocale, "en-US");
  controller.stop();
  controller.stop();
  assert.equal(instances[0].stopCalls, 1);
  instances[0].onend();
  controller.start({ value: "" }, "th-TH");
  instances[1].onend();
  controller.start({ value: "" }, "en-US");
  assert.equal(instances[1].startLocale, "th-TH");
  assert.equal(instances[2].startLocale, "en-US");
  assert.deepEqual(statuses, ["listening", "finishing", "", "listening", "no-speech", "listening"]);
});

test("maps recoverable errors and ignores stale events after disposal", () => {
  const { controller, instances, writes, carets, statuses } = setup();
  for (const error of ["no-speech", "not-allowed", "audio-capture", "network"]) {
    controller.start({ value: "Keep" }, "th-TH");
    const speech = instances.at(-1);
    speech.onerror({ error });
    speech.onend();
    assert.equal(statuses.at(-1), error);
    assert.ok(dictationCopy("th-TH")[error]);
  }
  controller.start({ value: "Keep" }, "en-US");
  const speech = instances.at(-1);
  controller.dispose();
  speech.onresult({ results: [result("late")] });
  assert.equal(speech.aborted, true);
  assert.equal(statuses.at(-1), "listening");
  assert.deepEqual(carets, [4, 4, 4, 4]);
  assert.deepEqual(writes, []);
});

test("initial silence timeout aborts cleanly and restores the caret once", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { controller, instances, carets, statuses } = setup();
  controller.start({ value: "Keep" }, "en-US");
  instances[0].onaudiostart();
  context.mock.timers.tick(8_000);
  assert.equal(instances[0].aborted, true);
  assert.deepEqual(carets, [4]);
  assert.deepEqual(statuses, ["listening", "no-speech"]);
});

test("handles InvalidStateError without wedging the next session", () => {
  class Recognition {
    start() {
      throw new DOMException("Already started", "InvalidStateError");
    }
  }
  const statuses = [];
  const carets = [];
  const controller = createDictationController({
    Recognition,
    writeText: () => assert.fail("A failed start cannot write a transcript"),
    restoreFocus: (caret) => carets.push(caret),
    onStatus: (status) => statuses.push(status),
  });
  controller.start({ value: "Keep" }, "en-US");
  controller.start({ value: "Keep" }, "en-US");
  assert.deepEqual(carets, [4, 4]);
  assert.deepEqual(statuses, ["unavailable", "unavailable"]);
});
