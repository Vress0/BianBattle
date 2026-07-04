"use client";

import { useEffect } from "react";
import { useSpeechRecognitionInput } from "@/hooks/useSpeechRecognitionInput";

interface SpeechInputButtonProps {
  // Only sends the NEW final transcript fragment — parent appends with functional update
  onAppendTranscript: (text: string) => void;
  // Parent tracks interim text (for display + clearing on send)
  onInterimTranscriptChange?: (text: string) => void;
  onListeningChange?: (listening: boolean) => void;
  disabled?: boolean;
}

export default function SpeechInputButton({
  onAppendTranscript,
  onInterimTranscriptChange,
  onListeningChange,
  disabled,
}: SpeechInputButtonProps) {
  const speech = useSpeechRecognitionInput({
    onFinalTranscript: onAppendTranscript,
    onInterimTranscriptChange,
    onListeningChange,
  });
  const {
    mounted,
    supported,
    isListening,
    error,
    startListening,
    stopListening,
  } = speech;

  useEffect(() => {
    if (disabled !== true || !isListening) return;
    void stopListening();
  }, [disabled, isListening, stopListening]);

  function handleClick() {
    if (isListening) {
      void stopListening();
      return;
    }
    startListening();
  }

  const title = !mounted
    ? "正在檢查語音輸入支援"
    : !supported
      ? "此瀏覽器不支援語音輸入，建議使用 Chrome 或 Safari"
      : isListening
        ? "停止語音輸入"
        : "語音輸入（中文）";

  const isDisabled = !mounted || !supported || disabled === true;

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={isDisabled}
        title={title}
        className={`shrink-0 rounded-lg px-3 py-2 text-sm transition-colors disabled:opacity-50 ${
          isListening
            ? "animate-pulse bg-red-700 text-white hover:bg-red-600"
            : "border border-amber-100/15 bg-[#0a1020]/85 text-slate-300 hover:border-cyan-300/45 hover:text-cyan-100"
        }`}
      >
        {isListening ? "⏹ 停止" : "🎙️"}
      </button>

      {mounted && !supported && (
        <p className="text-xs text-slate-500">不支援語音輸入，請用 Chrome 或 Safari</p>
      )}

      {error && (
        <p className="text-xs text-red-400">{error}</p>
      )}
    </div>
  );
}
