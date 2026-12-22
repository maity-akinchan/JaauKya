"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConcernAnalysis } from "@jaaukya/shared";
import { Mic, PhoneCall, PhoneOff, Send, Sparkles, Square, Volume2, VolumeX } from "lucide-react";
import type { AuthSession } from "@/lib/auth";
import { askConcern } from "@/lib/api";
import { LiveVoice } from "@/components/LiveVoice";
import { SaathiAnalysisCard } from "@/components/SaathiAnalysisCard";
import { VoiceConversationBanner } from "@/components/VoiceConversationBanner";
import { useHandsFreeVoiceAgent, type VoiceLang } from "@/lib/voice-agent";

interface ChatTurn {
  id: string;
  role: "parent" | "assistant";
  text: string;
  analysis?: ConcernAnalysis;
}

const LANGUAGES: Array<{ code: VoiceLang; label: string }> = [
  { code: "hi-IN", label: "हिन्दी" },
  { code: "en-IN", label: "English" },
  { code: "bn-IN", label: "বাংলা" },
  { code: "hinglish", label: "Hinglish" },
];

export function ParentCompanionChat({
  session,
  active = true,
  tripId,
  tripTitle,
  versionNumber,
  planText,
  quickPrompts = [],
  externalQuestion,
  onExternalQuestionHandled,
  onQuestion,
  onFeedback,
  sending,
}: {
  session: AuthSession;
  active?: boolean;
  tripId: string;
  tripTitle: string;
  versionNumber?: number;
  planText: string;
  quickPrompts?: string[];
  externalQuestion?: string | null;
  onExternalQuestionHandled?: () => void;
  onQuestion: (question: string) => void;
  onFeedback?: (action: "Ask" | "Change", item: string, text: string) => Promise<boolean>;
  sending: boolean;
}) {
  const [language, setLanguage] = useState<VoiceLang>("hi-IN");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: `Namaste! Ask me anything about ${tripTitle} — stay, backup plan, timing, or checklist answers.`,
    },
  ]);

  const stream = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const askRef = useRef<(q: string, reset?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [turns, busy]);

  const cancelRequest = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setBusy(false);
  }, []);

  const voice = useHandsFreeVoiceAgent({
    session,
    language,
    onFinalUtterance: (spoken) => void askRef.current(spoken),
    onInterimTranscript: (interim) => setDraft(interim),
    onInterrupt: cancelRequest,
    onNotice: setNotice,
  });

  const { handsFree, toggleHandsFree, interruptNow } = voice;
  useEffect(() => {
    if (active) return;
    if (handsFree) toggleHandsFree();
    else interruptNow(false);
  }, [active, handsFree, interruptNow, toggleHandsFree]);

  const ask = useCallback(
    async (questionText: string, reset = false) => {
      const cleaned = questionText.trim();
      if (!cleaned) return;
      cancelRequest();
      setDraft("");
      onQuestion(cleaned);
      setNotice("");
      setTurns((prev) => [...prev, { id: `p-${Date.now()}`, role: "parent", text: cleaned }]);
      setBusy(true);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const analysis = await askConcern(session, tripId, cleaned, language, versionNumber, {
          resetConversation: reset,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setTurns((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "assistant", text: analysis.answerSummary, analysis },
        ]);
        voice.speak(analysis.answerSummary, language);
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setNotice("Couldn’t reach SafarSaathi right now. Please try again.");
          voice.notifyAfterTurnError();
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setBusy(false);
        }
      }
    },
    [cancelRequest, language, onQuestion, session, tripId, versionNumber, voice]
  );

  useEffect(() => {
    askRef.current = ask;
  }, [ask]);

  useEffect(() => {
    if (!externalQuestion?.trim()) return;
    void askRef.current(externalQuestion);
    onExternalQuestionHandled?.();
  }, [externalQuestion, onExternalQuestionHandled]);

  async function sendFeedback(analysis: ConcernAnalysis) {
    if (!onFeedback || sending) return;
    const change = analysis.suggestedChangePreview;
    const check = analysis.suggestedChecklistTask;
    const item = change?.field || check?.item || "Plan";
    const message = change?.requestedValue || check?.question;
    if (!message) return;
    const sent = await onFeedback(change ? "Change" : "Ask", item.slice(0, 60), message.slice(0, 500));
    setNotice(
      sent
        ? `Sent to the organiser${versionNumber ? ` for v${versionNumber}` : ""}.`
        : "Couldn’t send this request."
    );
  }

  return (
    <section className="space-y-3 [overflow-wrap:anywhere]">
      {/* Compact Voice & Language Header */}
      <div className="relative isolate overflow-hidden rounded-[24px] bg-[#141923] p-4 text-white">
        <div
          aria-hidden
          className={`absolute -bottom-16 -z-10 h-32 w-full rounded-[50%] bg-gradient-to-r from-[#EE7A44] via-[#FFA980] to-[#57B9AC] blur-2xl ${
            busy || voice.isSpeaking || voice.listening ? "motion-safe:animate-pulse" : "opacity-55"
          }`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FFA980]">
              <Sparkles className="h-3 w-3" /> Safar Saathi
            </span>
            <p className="truncate text-base font-extrabold">{tripTitle}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={voice.toggleHandsFree}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-xs font-extrabold transition ${
                handsFree ? "bg-[#C0392B] text-white" : "bg-white text-[#141923]"
              }`}
            >
              {handsFree ? <PhoneOff size={15} /> : <PhoneCall size={15} />}
              {handsFree ? "End call" : "Talk live"}
            </button>
            <button
              type="button"
              onClick={voice.toggleVoiceReplies}
              aria-label={voice.voiceEnabled ? "Mute voice replies" : "Read replies aloud"}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
                voice.voiceEnabled ? "bg-[#1D7A56] text-white" : "bg-white/15 text-white/80 hover:bg-white/25"
              }`}
            >
              {voice.voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
          <div className="flex flex-wrap gap-1">
            {LANGUAGES.map((option) => (
              <button
                key={option.code}
                type="button"
                onClick={() => {
                  voice.interruptNow(false);
                  setLanguage(option.code);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  language === option.code ? "bg-white text-[#141923]" : "bg-white/10 text-white/80 hover:bg-white/20"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => voice.speak(planText, language, true)}
            className="text-[11px] font-bold text-[#FFA980] hover:underline"
          >
            Read summary aloud
          </button>
        </div>
      </div>

      {/* Live audio call option (auto-falls back to hands-free voice when live audio is unavailable) */}
      {active && (
        <LiveVoice
          session={session}
          language={language}
          tripId={tripId}
          versionNumber={versionNumber}
          compact
          onStart={() => {
            if (voice.handsFree) voice.toggleHandsFree();
            else voice.interruptNow(false);
          }}
          onFallbackHandsFree={() => {
            if (!voice.handsFree) voice.toggleHandsFree();
          }}
        />
      )}

      <VoiceConversationBanner
        handsFree={voice.handsFree}
        listening={voice.listening}
        isSpeaking={voice.isSpeaking}
        busy={busy}
        interimText={voice.listening ? draft : undefined}
        contextLabel={tripTitle}
        onInterrupt={() => voice.interruptNow(true)}
        onEndCall={voice.toggleHandsFree}
      />

      {notice && (
        <p role="status" className="text-xs font-bold text-[#B85C14]">
          {notice}
        </p>
      )}

      {/* Contextual one-tap starter prompts */}
      {quickPrompts.length > 0 && turns.length <= 1 && (
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.slice(0, 4).map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void ask(prompt)}
              className="rounded-full border border-[#E7E3DC] bg-[#FAF8F5] px-3 py-1.5 text-left text-xs font-bold text-[#141923] transition hover:border-[#EE7A44] hover:bg-[#FFF4EA]"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Conversation stream */}
      <div ref={stream} role="log" className="max-h-80 space-y-3 overflow-y-auto pr-1">
        {turns.map((turn) => (
          <div key={turn.id} className={`flex ${turn.role === "parent" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
                turn.role === "parent"
                  ? "rounded-br-sm bg-[#141923] text-white"
                  : "rounded-bl-sm bg-[#FAF8F5] text-[#141923]"
              }`}
            >
              <p className="whitespace-pre-wrap">{turn.text}</p>
              {turn.analysis && (
                <SaathiAnalysisCard
                  analysis={turn.analysis}
                  onFollowUp={(prompt) => void ask(prompt)}
                  onSendFeedback={onFeedback ? (a) => void sendFeedback(a) : undefined}
                  sendingFeedback={sending}
                />
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm bg-[#FAF8F5] px-4 py-2.5 text-xs font-semibold text-[#6B7280]">
              Safar Saathi is checking the plan…
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(draft);
        }}
        className="flex items-center gap-2"
      >
        <button
          type="button"
          onClick={voice.toggleMic}
          aria-label={voice.listening ? "Send spoken question" : "Speak question"}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition ${
            voice.listening
              ? "bg-[#1D7A56] text-white"
              : "bg-[#FCE0CE] text-[#B85C14] hover:opacity-90"
          }`}
        >
          {voice.listening ? <Square className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>
        <input
          type="text"
          aria-label="Ask about this plan"
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, 500))}
          placeholder={voice.listening ? "Listening…" : "Ask in Hindi, English, Bengali…"}
          className="min-w-0 flex-1 rounded-full border border-[#E7E3DC] bg-[#FAF8F5] px-4 py-2.5 text-sm outline-none focus:border-[#EE7A44]"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send question"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EE7A44] text-white disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </section>
  );
}
