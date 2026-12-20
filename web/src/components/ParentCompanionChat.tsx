"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ConcernAnalysis, VoiceLanguageCode } from "@jaaukya/shared";
import { Mic, Send, Square, Volume2, VolumeX } from "lucide-react";
import type { AuthSession } from "@/lib/auth";
import { startLiveVoiceCapture, type LiveVoiceController } from "@/lib/transcribe";
import { askConcern } from "@/lib/api";

interface ChatTurn {
  id: string;
  role: "parent" | "assistant";
  text: string;
  analysis?: ConcernAnalysis;
}

const LANGUAGES: Array<{ code: VoiceLanguageCode | "hinglish"; label: string }> = [
  { code: "hi-IN", label: "हिन्दी" },
  { code: "en-IN", label: "English" },
  { code: "bn-IN", label: "বাংলা" },
  { code: "hinglish", label: "Hinglish" },
];

export function ParentCompanionChat({
  session,
  tripId,
  tripTitle,
  versionNumber, planText, onQuestion, onFeedback, sending,
}: {
  session: AuthSession;
  tripId: string;
  tripTitle: string;
  versionNumber?: number;
  planText: string;
  onQuestion: (question: string) => void;
  onFeedback?: (action: "Ask" | "Change", item: string, text: string) => Promise<boolean>;
  sending: boolean;
}) {
  const [language, setLanguage] = useState<VoiceLanguageCode | "hinglish">("hi-IN");
  const [draft, setDraft] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: `Namaste! Ask me anything about ${tripTitle} in Hindi, English, Bengali, or Hinglish — you can interrupt me anytime.`,
    },
  ]);

  const [listening, setListening] = useState(false);
  const voiceRef = useRef<LiveVoiceController | null>(null);
  const voiceRun = useRef(0);
  const stream = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [turns]);
  const abortRef = useRef<AbortController | null>(null);

  const interruptNow = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    voiceRun.current++;
    voiceRef.current?.stop();
    voiceRef.current = null;
    setListening(false);
    setIsSpeaking(false);
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setBusy(false);
  }, []);

  useEffect(() => () => interruptNow(), [interruptNow]);

  const speak = useCallback(
    (text: string, lang: VoiceLanguageCode | "hinglish", manual = false) => {
      if (!manual && !voiceEnabled) return;
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
        setNotice("Reading aloud isn’t available on this device.");
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === "hinglish" ? "hi-IN" : lang;
      utter.onstart = () => setIsSpeaking(true);
      utter.onend = () => setIsSpeaking(false);
      utter.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utter);
    },
    [voiceEnabled]
  );

  async function ask(questionText: string, reset = false) {
    const cleaned = questionText.trim();
    if (!cleaned) return;
    interruptNow();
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
      speak(analysis.answerSummary, language);
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        setNotice("Couldn’t reach SafarSaathi right now. Please try again.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  async function startVoiceInput() {
    interruptNow();
    if (listening) return;
    const run = voiceRun.current;
    setListening(true);
    setNotice("");
    try {
      const capture = await startLiveVoiceCapture({
        session,
        languageCode: language === "hinglish" ? "hi-IN" : language,
        onTranscript: text => { if (run === voiceRun.current) setDraft(text.slice(0, 500)); },
        onError: message => {
          if (run !== voiceRun.current) return;
          interruptNow();
          setNotice(message);
        },
      });
      if (run !== voiceRun.current) capture.stop();
      else voiceRef.current = capture;
    } catch {
      if (run !== voiceRun.current) return;
      setListening(false);
      setNotice("Voice input is unavailable. Please type your question.");
    }
  }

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center rounded-full bg-[#FFF4EA] px-3 py-1 text-[11px] font-extrabold text-[#B85C14]">
            1-on-1 SafarSaathi
          </span>
          <h2 className="mt-1 text-lg font-extrabold text-[#141923]">Talk through this trip</h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => { interruptNow(); setLanguage(l.code); }}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                language === l.code
                  ? "bg-[#141923] text-white"
                  : "bg-[#FAF8F5] text-[#6B7280] hover:text-[#141923]"
              }`}
            >
              {l.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              if (voiceEnabled) interruptNow();
              setVoiceEnabled(!voiceEnabled);
            }}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold ${
              voiceEnabled ? "bg-[#EAF6F0] text-[#1D7A56]" : "bg-[#FAF8F5] text-[#6B7280]"
            }`}
          >
            {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            {voiceEnabled ? "Voice on" : "Muted"}
          </button>
        </div>
      </div>

      {(isSpeaking || busy) && (
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-[#FCE0CE] px-4 py-2.5">
          <span className="text-xs font-bold text-[#B85C14]">
            {busy ? "SafarSaathi is checking the plan…" : "SafarSaathi is speaking…"}
          </span>
          <button
            type="button"
            onClick={interruptNow}
            className="inline-flex items-center gap-1 rounded-full bg-[#EE7A44] px-3.5 py-1 text-xs font-extrabold text-white"
          >
            <Square className="h-3 w-3" />
            Interrupt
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

              {turn.analysis && (
                <div className="mt-2 space-y-1 text-xs">
                  <strong>{{ RECORDED: "From the checklist", UNCONFIRMED: "Still to confirm", NEEDS_RECHECK: "Check again", TIMING_CONFLICT: "Times overlap" }[turn.analysis.groundingStatus]}</strong>
                  {turn.analysis.citations.map(c => (
                    <p key={c.taskId}>{c.question} · {c.answerText} — {c.owner} ({c.date}) · {c.source}</p>
                  ))}
                  <button disabled={listening} type="button" onClick={() => speak(turn.text, turn.analysis!.language, true)}>Read aloud</button>
                </div>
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
                  <button type="button" disabled={sending} onClick={() => void sendFeedback(turn.analysis!)}
                    className="mt-2 rounded-full bg-[#141923] px-3 py-2 font-bold text-white">
                    {turn.analysis.suggestedChangePreview ? "Request change" : "Ask the organiser"}
                  </button>
                </div>
              )}

              {turn.analysis?.followUpPrompts && turn.analysis.followUpPrompts.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {turn.analysis.followUpPrompts.slice(0, 3).map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void ask(prompt)}
                      className="rounded-full bg-[#EAF4F4] px-3 py-1 text-[11px] font-bold text-[#141923] hover:bg-[#DCEBE9]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
        <button type="button" disabled={listening} onClick={() => speak(planText, language, true)}>Read plan aloud</button>
        {turns.length === 1 && ["Hotel mein heater hai?", "সন্ধ্যা পাঁচটার মধ্যে ফিরে এসো", "What is the backup plan?"].map(sample =>
          <button key={sample} type="button" className="rounded-full bg-[#FAF8F5] px-3 py-2" onClick={() => void ask(sample)}>{sample}</button>
        )}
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
          onClick={startVoiceInput}
          aria-label={listening ? "Stop listening" : "Speak question"}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FCE0CE] text-[#B85C14] hover:opacity-90"
        >
          {listening ? <Square className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>
        <input
          type="text"
          aria-label="Ask about this plan"
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, 500))}
          placeholder="Ask in Hindi, English, Bengali…"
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
