"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: Event & { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionInstance;
}

interface UseSpeechRecognitionInputOptions {
  lang?: string;
  continuous?: boolean;
  onFinalTranscript?: (text: string) => void;
  onInterimTranscriptChange?: (text: string) => void;
  onListeningChange?: (listening: boolean) => void;
}

export interface SpeechTranscriptSnapshot {
  finalTranscript: string;
  interimTranscript: string;
  text: string;
}

type MountState = { supported: boolean } | null;

function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function mergeTranscript(finalTranscript: string, interimTranscript: string): string {
  return [finalTranscript.trim(), interimTranscript.trim()].filter(Boolean).join(" ").trim();
}

export function useSpeechRecognitionInput({
  lang = "zh-TW",
  continuous = true,
  onFinalTranscript,
  onInterimTranscriptChange,
  onListeningChange,
}: UseSpeechRecognitionInputOptions = {}) {
  const [mountState, setMountState] = useState<MountState>(null);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const sessionFinalRef = useRef("");
  const sessionInterimRef = useRef("");
  const lastFinalTextRef = useRef("");
  const stopResolverRef = useRef<((snapshot: SpeechTranscriptSnapshot) => void) | null>(null);
  const callbacksRef = useRef({
    onFinalTranscript,
    onInterimTranscriptChange,
    onListeningChange,
  });

  const mounted = mountState !== null;
  const supported = mountState?.supported ?? false;

  useEffect(() => {
    callbacksRef.current = {
      onFinalTranscript,
      onInterimTranscriptChange,
      onListeningChange,
    };
  }, [onFinalTranscript, onInterimTranscriptChange, onListeningChange]);

  const snapshot = useCallback((): SpeechTranscriptSnapshot => {
    const finalText = sessionFinalRef.current.trim();
    const interimText = sessionInterimRef.current.trim();
    return {
      finalTranscript: finalText,
      interimTranscript: interimText,
      text: mergeTranscript(finalText, interimText),
    };
  }, []);

  const resolveStop = useCallback(
    (delayMs = 0) => {
      const resolver = stopResolverRef.current;
      if (!resolver) return;
      stopResolverRef.current = null;
      window.setTimeout(() => resolver(snapshot()), delayMs);
    },
    [snapshot]
  );

  const resetTranscript = useCallback(() => {
    sessionFinalRef.current = "";
    sessionInterimRef.current = "";
    lastFinalTextRef.current = "";
    setFinalTranscript("");
    setInterimTranscript("");
    callbacksRef.current.onInterimTranscriptChange?.("");
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setMountState({ supported: Boolean(getSpeechRecognition()) });
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    callbacksRef.current.onListeningChange?.(isListening);
  }, [isListening]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      resolveStop();
    };
  }, [resolveStop]);

  const startListening = useCallback(
    (options: { reset?: boolean } = {}) => {
      const SR = getSpeechRecognition();
      if (!SR) {
        setError("此瀏覽器不支援語音輸入。");
        return false;
      }
      if (recognitionRef.current) return true;

      if (options.reset !== false) {
        resetTranscript();
      }
      setError(null);

      const recognition = new SR();
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = continuous;
      recognitionRef.current = recognition;

      recognition.onresult = (e: SpeechRecognitionEventLike) => {
        let interimText = "";
        let finalText = "";

        for (let i = e.resultIndex; i < e.results.length; i++) {
          const transcript = e.results[i][0]?.transcript ?? "";
          if (e.results[i].isFinal) {
            finalText += transcript;
          } else {
            interimText += transcript;
          }
        }

        const cleanedInterim = interimText.trim();
        sessionInterimRef.current = cleanedInterim;
        setInterimTranscript(cleanedInterim);
        callbacksRef.current.onInterimTranscriptChange?.(cleanedInterim);

        const cleanedFinal = finalText.trim();
        if (!cleanedFinal) return;

        sessionFinalRef.current = mergeTranscript(sessionFinalRef.current, cleanedFinal);
        sessionInterimRef.current = "";
        setFinalTranscript(sessionFinalRef.current);
        setInterimTranscript("");
        callbacksRef.current.onInterimTranscriptChange?.("");

        if (cleanedFinal !== lastFinalTextRef.current) {
          lastFinalTextRef.current = cleanedFinal;
          callbacksRef.current.onFinalTranscript?.(cleanedFinal);
        }
      };

      recognition.onerror = (e: Event & { error: string }) => {
        if (e.error === "not-allowed" || e.error === "permission-denied") {
          setError("麥克風權限未開啟");
        } else if (e.error === "no-speech") {
          setError("沒有辨識到內容");
        } else if (e.error !== "aborted") {
          setError("語音辨識錯誤，請再試一次。");
          console.warn("[SpeechInput] error:", e.error);
        }
        setIsListening(false);
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
        callbacksRef.current.onInterimTranscriptChange?.("");
        resolveStop(80);
      };

      try {
        recognition.start();
        setIsListening(true);
        return true;
      } catch {
        recognitionRef.current = null;
        setIsListening(false);
        setError("語音辨識啟動失敗，請再試一次。");
        resolveStop();
        return false;
      }
    },
    [continuous, lang, resetTranscript, resolveStop]
  );

  const stopListening = useCallback(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return Promise.resolve(snapshot());

    return new Promise<SpeechTranscriptSnapshot>((resolve) => {
      stopResolverRef.current = resolve;
      try {
        recognition.stop();
      } catch {
        recognitionRef.current = null;
        setIsListening(false);
        resolveStop();
      }
    });
  }, [resolveStop, snapshot]);

  const abortListening = useCallback(() => {
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setIsListening(false);
    resolveStop();
  }, [resolveStop]);

  return {
    mounted,
    supported,
    isListening,
    interimTranscript,
    finalTranscript,
    transcript: mergeTranscript(finalTranscript, interimTranscript),
    error,
    startListening,
    stopListening,
    abortListening,
    resetTranscript,
  };
}
