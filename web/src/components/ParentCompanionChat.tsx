"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConcernAnalysis } from "@jaaukya/shared";
import { Mic, PhoneCall, PhoneOff, Send, Square, Volume2, VolumeX } from "lucide-react";
import type { AuthSession } from "@/lib/auth";
import { askConcern } from "@/lib/api";
import { LiveVoice } from "@/components/LiveVoice";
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
      text: `What would you like to check about ${tripTitle}?`,
    },
  ]);

  const stream = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const askRef = useRef<(q: string, reset?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [turns]);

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

  async function sendFeedback(analysis: ConcernAnalysis) {
    if (!onFeedback || sending) return;
    const change = analysis.suggestedChangePreview;
    const check = analysis.suggestedChecklistTask;
    const item = change?.field || check?.item || "Plan";
    const message = change?.requestedValue || check?.question;
    if (!message) return;
    const sent = await onFeedback(change ? "Change" : "Ask", item.slice(0, 60), message.slice(0, 500));
    setNotice(sent ? `Sent to the organiser for v${versionNumber}.` : "Couldn’t send this request.");
  }

  return (
    <section className="[overflow-wrap:anywhere]">
      <div className="relative isolate mb-2 flex min-h-44 flex-col items-center justify-center gap-2 overflow-hidden rounded-[26px] bg-[#141923] p-4 text-white">
        <div aria-hidden className={`absolute -bottom-16 -z-10 h-32 w-full rounded-[50%] bg-gradient-to-r from-[#EE7A44] via-[#FFA980] to-[#57B9AC] blur-2xl ${busy || voice.isSpeaking || voice.listening ? "motion-safe:animate-pulse" : "opacity-60"}`} />
        <span className="text-xs font-semibold text-[#FFA980]">Safar Saathi</span>
        <strong className="max-w-full truncate text-lg">{tripTitle}</strong>
        <button type="button" onClick={voice.toggleHandsFree} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#141923]">
          {handsFree ? <PhoneOff size={18}/> : <PhoneCall size={18}/>}
          {handsFree ? "End call" : "Talk about this trip"}
        </button>
      </div>
      <details className="mb-3 rounded-xl bg-[#FAF8F5] px-3 py-2">
        <summary className="cursor-pointer text-sm font-bold">Voice and language</summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="Language" value={language}
            className="rounded-lg bg-white px-2 py-1 text-sm"
            onChange={event => { voice.interruptNow(false); setLanguage(event.target.value as VoiceLang); }}>
            {LANGUAGES.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
          </select>
          <button type="button" onClick={() => voice.speak(planText, language, true)} className="text-xs font-bold underline">
            Read plan aloud
          </button>
          <button
            type="button"
            onClick={voice.toggleVoiceReplies}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
              voice.voiceEnabled ? "bg-[#EAF6F0] text-[#1D7A56]" : "bg-[#FAF8F5] text-[#6B7280]"
            }`}
          >
            {voice.voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            {voice.voiceEnabled ? "Voice on" : "Muted"}
          </button>
          {active && <LiveVoice session={session} language={language} tripId={tripId} versionNumber={versionNumber} onStart={() => { if (voice.handsFree) voice.toggleHandsFree(); else voice.interruptNow(false); }} />}
        </div>
      </details>

      {(voice.handsFree || voice.listening || voice.isSpeaking || busy) && (
        <div
          role="status"
          aria-live="polite"
          className={`mt-3 flex items-center justify-between gap-2 rounded-2xl px-4 py-2.5 ${
            voice.listening ? "bg-[#EAF6F0]" : "bg-[#FCE0CE]"
          }`}
        >
          <span
            className={`text-xs font-bold ${
              voice.listening ? "text-[#1D7A56]" : "text-[#B85C14]"
            }`}
          >
            {busy
              ? "SafarSaathi is checking the plan…"
              : voice.isSpeaking
                ? "SafarSaathi is speaking… tap Interrupt to speak"
                : voice.listening
                  ? "Listening… speak naturally and pause to send"
                  : "Live voice active"}
          </span>
          <button
            type="button"
            onClick={() => voice.interruptNow(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EE7A44] px-3.5 py-1 text-xs font-extrabold text-white"
          >
            <Square className="h-3 w-3" />
            {voice.isSpeaking || busy ? "Interrupt" : "Stop"}
          </button>
        </div>
      )}

      {notice && (
        <p role="status" className="mt-2 text-xs font-bold text-[#B85C14]">
          {notice}
        </p>
      )}

      <div ref={stream} role="log" className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1">
        {turns.map((turn) => (
          <div key={turn.id} className={`flex ${turn.role === "parent" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                turn.role === "parent"
                  ? "bg-[#141923] text-white"
                  : "bg-[#FAF8F5] text-[#141923]"
              }`}
            >
              <p className="whitespace-pre-wrap">{turn.text}</p>

              {turn.analysis?.modelSource === "deterministic-fallback" && <small>Using saved trip details</small>}
              {!!turn.analysis?.citations.length && (
                <details className="mt-2 text-xs">
                  <summary className="cursor-pointer font-bold">Checklist sources</summary>
                  {turn.analysis.citations.map(c => <p key={c.taskId} className="mt-1">{c.question} · {c.answerText}</p>)}
                </details>
              )}

              {turn.analysis?.backupOptionHighlight && (
                <div className="mt-2.5 rounded-xl bg-[#EAF6F0] p-3 text-xs text-[#141923]">
                  <p className="font-extrabold text-[#1D7A56]">
                    Prepared Plan B · {turn.analysis.backupOptionHighlight.label}
                  </p>
                  <p className="mt-0.5">{turn.analysis.backupOptionHighlight.detail}</p>
                  {turn.analysis.backupOptionHighlight.reviewNote && (
                    <p className="mt-0.5 text-[#6B7280]">{turn.analysis.backupOptionHighlight.reviewNote}</p>
                  )}
                </div>
              )}

              {turn.analysis?.suggestedChangePreview && (
                <div className="mt-2.5 rounded-xl bg-[#FFF4EA] p-3 text-xs text-[#141923]">
                  <p className="font-extrabold text-[#B85C14]">
                    Suggested change · {turn.analysis.suggestedChangePreview.field}
                  </p>
                  <p className="mt-0.5 font-bold">
                    {turn.analysis.suggestedChangePreview.currentValue} →{" "}
                    {turn.analysis.suggestedChangePreview.requestedValue}
                  </p>
                  <p className="mt-0.5 text-[#6B7280]">{turn.analysis.suggestedChangePreview.impactNote}</p>
                </div>
              )}

              {onFeedback && turn.analysis && (turn.analysis.suggestedChangePreview || turn.analysis.suggestedChecklistTask) && (
                <div className="mt-2 text-xs">
                  {!turn.analysis.suggestedChangePreview && <p>{turn.analysis.suggestedChecklistTask?.question}</p>}
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => void sendFeedback(turn.analysis!)}
                    className="mt-2 rounded-full bg-[#141923] px-3 py-2 font-bold text-white"
                  >
                    {turn.analysis.suggestedChangePreview ? "Request change" : "Ask the organiser"}
                  </button>
                </div>
              )}

            </div>
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(draft);
        }}
        className="mt-4 flex items-center gap-2"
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
