export const DICTATION_LANGUAGE_KEY = "daybreak_dictation_lang";

export const dictationLanguages = [
  { locale: "en-US", label: "EN" },
  { locale: "th-TH", label: "ไทย" },
];

const copy = {
  "en-US": {
    language: "Dictation language",
    start: "Start dictation",
    stop: "Stop dictation",
    listening: "Listening…",
    finishing: "Finishing dictation…",
    unsupported: "Dictation is unavailable in this browser. You can still type.",
    "no-speech": "No speech detected. Try the mic again or keep typing.",
    "not-allowed": "Allow microphone access in your browser settings to dictate.",
    "audio-capture": "No microphone available. Check your device or keep typing.",
    network: "Dictation lost its connection. Try again or keep typing.",
    unavailable: "Dictation could not start or finish. Try again or keep typing.",
  },
  "th-TH": {
    language: "ภาษาสำหรับการพิมพ์ด้วยเสียง",
    start: "เริ่มพิมพ์ด้วยเสียง",
    stop: "หยุดพิมพ์ด้วยเสียง",
    listening: "กำลังฟัง…",
    finishing: "กำลังแปลงเสียงเป็นข้อความ…",
    unsupported: "เบราว์เซอร์นี้ไม่รองรับการพิมพ์ด้วยเสียง แต่ยังพิมพ์ข้อความได้ตามปกติ",
    "no-speech": "ไม่ได้ยินเสียงพูด ลองกดไมค์อีกครั้งหรือพิมพ์ต่อได้เลย",
    "not-allowed": "เปิดสิทธิ์ใช้ไมโครโฟนในการตั้งค่าเบราว์เซอร์เพื่อพิมพ์ด้วยเสียง",
    "audio-capture": "ไม่พบไมโครโฟน ตรวจสอบอุปกรณ์หรือพิมพ์ต่อได้เลย",
    network: "การเชื่อมต่อสำหรับพิมพ์ด้วยเสียงขัดข้อง ลองใหม่หรือพิมพ์ต่อได้เลย",
    unavailable: "การพิมพ์ด้วยเสียงขัดข้อง ลองใหม่หรือพิมพ์ต่อได้เลย",
  },
};

export function dictationCopy(locale) {
  return copy[locale];
}

export function readDictationLanguage(browser) {
  const requested = new URL(browser.location.href).searchParams.get("lang");
  if (requested === "en" || requested === "th") return requested === "th" ? "th-TH" : "en-US";
  try {
    if (browser.localStorage.getItem(DICTATION_LANGUAGE_KEY) === "th-TH") return "th-TH";
  } catch {
    // Dictation still works when storage is blocked.
  }
  return "en-US";
}

export function saveDictationLanguage(browser, locale) {
  try {
    browser.localStorage.setItem(DICTATION_LANGUAGE_KEY, locale);
  } catch {
    // Keep the current selection usable when storage is blocked.
  }
  const url = new URL(browser.location.href);
  if (["en", "th"].includes(url.searchParams.get("lang"))) {
    url.searchParams.delete("lang");
    browser.history.replaceState(browser.history.state, "", url);
  }
}

export function speechRecognitionConstructor(browser) {
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function isComposingEnter(event) {
  return event.isComposing || event.keyCode === 229;
}

function mergeSegment(transcript, segment) {
  if (!transcript || !segment) return transcript || segment;

  // Android can replay a cumulative result, including unspaced Thai text.
  const cumulative = segment.startsWith(transcript);
  const nextCharacter = segment[transcript.length];
  if (cumulative && (!nextCharacter || /\s|\p{P}|\p{Script=Thai}/u.test(nextCharacter))) return segment;

  const previousWords = transcript.split(/\s+/u);
  const words = segment.split(/\s+/u);
  for (let count = Math.min(previousWords.length, words.length); count >= 2; count--) {
    if (previousWords.slice(-count).join(" ") === words.slice(0, count).join(" ")) {
      const remainder = words.slice(count).join(" ");
      return remainder ? `${transcript} ${remainder}` : transcript;
    }
  }
  return `${transcript} ${segment}`;
}

function readTranscript(results) {
  let transcript = "";
  let interim = "";
  for (const result of Array.from(results)) {
    const segment = result[0]?.transcript.trim() ?? "";
    if (result.isFinal) transcript = mergeSegment(transcript, segment);
    else interim = segment;
  }
  return mergeSegment(transcript, interim);
}

function errorStatus(error) {
  switch (error) {
    case "no-speech":
    case "not-allowed":
    case "audio-capture":
    case "network":
      return error;
    case "NotAllowedError":
    case "service-not-allowed":
    case "SecurityError":
      return "not-allowed";
    default:
      return "unavailable";
  }
}

const INITIAL_SILENCE_MS = 8_000;

export function createDictationController({ Recognition, writeText, restoreFocus, onStatus }) {
  let session;

  function dispose() {
    if (!session) return;
    const { recognition, clearSilenceTimer } = session;
    // Invalidate callbacks before abort(), which can synchronously dispatch events.
    session = undefined;
    clearSilenceTimer();
    recognition.abort();
  }

  function start({ value, start, end, maxLength }, locale) {
    if (!Recognition || session) return;
    const selectionStart = start ?? value.length;
    const prefix = value.slice(0, selectionStart);
    const suffix = value.slice(end ?? selectionStart);
    let caret = value.length;
    let renderedValue = value;
    let heardSpeech = false;
    let silenceTimer;
    let stopping = false;
    let recognition;
    try {
      recognition = new Recognition();
    } catch (error) {
      onStatus(errorStatus(error.name));
      restoreFocus(caret);
      return;
    }
    const current = { recognition, stop, clearSilenceTimer };
    session = current;

    function clearSilenceTimer() {
      clearTimeout(silenceTimer);
    }

    function finish(status) {
      if (session !== current) return;
      session = undefined;
      clearSilenceTimer();
      onStatus(status);
      restoreFocus(caret);
    }

    function stop() {
      if (stopping) return;
      stopping = true;
      clearSilenceTimer();
      onStatus("finishing");
      try {
        recognition.stop();
      } catch (error) {
        finish(errorStatus(error.name));
      }
    }

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onaudiostart = () => {
      if (session !== current || stopping) return;
      clearSilenceTimer();
      silenceTimer = setTimeout(() => {
        finish("no-speech");
        recognition.abort();
      }, INITIAL_SILENCE_MS);
    };
    recognition.onspeechstart = clearSilenceTimer;
    recognition.onresult = ({ results }) => {
      if (session !== current) return;
      const transcript = readTranscript(results);
      if (transcript) {
        heardSpeech = true;
        clearSilenceTimer();
      }
      const separator = transcript && /\S$/u.test(prefix) ? " " : "";
      const available = maxLength >= 0 ? Math.max(0, maxLength - prefix.length - suffix.length) : Infinity;
      const insertion = (separator + transcript).slice(0, available).replace(/[\uD800-\uDBFF]$/u, "");
      const inserted = Boolean(insertion.trim());
      caret = inserted ? prefix.length + insertion.length : value.length;
      const next = inserted ? prefix + insertion + suffix : value;
      if (next !== renderedValue) {
        renderedValue = next;
        writeText(next);
      }
    };
    recognition.onend = () => finish(heardSpeech || stopping ? "" : "no-speech");
    recognition.onerror = ({ error }) => finish(errorStatus(error));
    try {
      recognition.lang = locale;
      recognition.start();
      if (session === current) onStatus("listening");
    } catch (error) {
      finish(errorStatus(error.name));
    }
  }

  return {
    start,
    stop: () => session?.stop(),
    dispose,
  };
}

export function dictationInputSnapshot(input) {
  const focused = input.ownerDocument.activeElement === input;
  return {
    value: input.value,
    start: focused ? input.selectionStart : null,
    end: focused ? input.selectionEnd : null,
    maxLength: input.maxLength,
  };
}

export function restoreDictationCaret(input, caret) {
  if (!input?.isConnected) return;
  input.focus();
  input.setSelectionRange(caret, caret);
}
