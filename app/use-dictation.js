import { useEffect, useRef, useState } from "react";
import {
  createDictationController, dictationInputSnapshot, readDictationLanguage, restoreDictationCaret,
  saveDictationLanguage, speechRecognitionConstructor,
} from "../public/planner/js/dictation.js";

export function useDictation(inputRef, setInput) {
  const [locale, setLocale] = useState("en-US");
  const [supported, setSupported] = useState(false);
  const [status, setStatus] = useState("");
  const controller = useRef(null);
  const focusFrame = useRef(0);

  useEffect(() => {
    const Recognition = speechRecognitionConstructor(window);
    setSupported(Boolean(Recognition));
    setLocale(readDictationLanguage(window));
    setStatus(Recognition ? "" : "unsupported");

    const instance = createDictationController({
      Recognition,
      writeText: setInput,
      restoreFocus: (caret) => {
        // Let React commit the controlled value before setting the selection.
        focusFrame.current = window.requestAnimationFrame(() => restoreDictationCaret(inputRef.current, caret));
      },
      onStatus: setStatus,
    });
    controller.current = instance;

    function cancel() {
      instance.dispose();
      window.cancelAnimationFrame(focusFrame.current);
    }
    function restorePage(event) {
      if (!event.persisted) return;
      setLocale(readDictationLanguage(window));
      setStatus(Recognition ? "" : "unsupported");
    }
    window.addEventListener("pagehide", cancel);
    window.addEventListener("pageshow", restorePage);
    return () => {
      window.removeEventListener("pagehide", cancel);
      window.removeEventListener("pageshow", restorePage);
      cancel();
      controller.current = null;
    };
  }, [inputRef, setInput]);

  function chooseLanguage(next) {
    saveDictationLanguage(window, next);
    setLocale(next);
  }

  function toggle() {
    if (status === "listening") {
      controller.current?.stop();
    } else if (status !== "finishing" && inputRef.current) {
      window.cancelAnimationFrame(focusFrame.current);
      controller.current?.start(dictationInputSnapshot(inputRef.current), locale);
    }
  }

  function cancel() {
    controller.current?.dispose();
    window.cancelAnimationFrame(focusFrame.current);
    setStatus(supported ? "" : "unsupported");
  }

  return { supported, locale, status, chooseLanguage, toggle, cancel };
}
