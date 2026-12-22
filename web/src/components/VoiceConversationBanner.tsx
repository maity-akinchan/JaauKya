"use client";

import { useEffect, useState } from "react";
import { Mic, PhoneOff, Sparkles, Square } from "lucide-react";

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function VoiceConversationBanner({
  handsFree,
  listening,
  isSpeaking,
  busy,
  interimText,
  onInterrupt,
  onEndCall,
  contextLabel,
}: {
  handsFree: boolean;
  listening: boolean;
  isSpeaking: boolean;
  busy: boolean;
  interimText?: string;
  onInterrupt: () => void;
  onEndCall?: () => void;
  contextLabel?: string;
}) {
  const active = handsFree || listening || isSpeaking;
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!handsFree) {
      setSeconds(0);
      return;
    }
    const id = window.setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [handsFree]);

  if (!active) return null;

  const statusText = busy
    ? "Checking the plan…"
    : isSpeaking
      ? "Safar Saathi is speaking"
      : listening
        ? "Listening — speak naturally"
        : "Hands-free voice ready";

  const barHeights = isSpeaking
    ? [14, 24, 18, 26, 12]
    : listening
      ? [10, 20, 26, 16, 12]
      : busy
        ? [8, 12, 16, 12, 8]
        : [6, 8, 10, 8, 6];

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl bg-[#141923] px-4 py-3 text-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 items-end gap-0.5" aria-hidden="true">
            {barHeights.map((h, i) => (
              <span
                key={i}
                style={{ height: `${h}px` }}
                className={`w-1 rounded-full transition-all duration-200 ${
                  listening
                    ? "bg-[#57B9AC] motion-safe:animate-pulse"
                    : isSpeaking
                      ? "bg-[#FFA980] motion-safe:animate-pulse"
                      : "bg-white/40"
                }`}
              />
            ))}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#FFA980]">
                {listening ? <Mic className="h-3 w-3 text-[#57B9AC]" /> : <Sparkles className="h-3 w-3" />}
                {statusText}
              </span>
              {handsFree && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/80">
                  {formatDuration(seconds)}
                </span>
              )}
            </div>
            {interimText?.trim() ? (
              <p className="mt-0.5 truncate text-xs text-white/90">“{interimText.trim()}”</p>
            ) : (
              <p className="mt-0.5 truncate text-[11px] text-white/65">
                {contextLabel
                  ? `${contextLabel} · Pause to send or tap Interrupt`
                  : "Pause briefly to send · Tap Interrupt anytime"}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onInterrupt}
            className="inline-flex items-center gap-1 rounded-full bg-[#EE7A44] px-3 py-1.5 text-xs font-extrabold text-white hover:opacity-90"
          >
            <Square className="h-3 w-3" />
            {isSpeaking || busy ? "Interrupt" : "Stop"}
          </button>
          {handsFree && onEndCall && (
            <button
              type="button"
              onClick={onEndCall}
              aria-label="End hands-free call"
              className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
            >
              <PhoneOff className="h-3 w-3" /> End
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
