"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { matchTripsFromUtterance } from "@jaaukya/shared";
import { Hash, Mic, PhoneCall, PhoneOff, Send, Square, Volume2, VolumeX, X } from "lucide-react";
import { LiveVoice } from "@/components/LiveVoice";
import { SaathiAnalysisCard } from "@/components/SaathiAnalysisCard";
import { VoiceConversationBanner } from "@/components/VoiceConversationBanner";
import { askConcern } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { GUIDE_LANGUAGES } from "@/lib/languages";
import { useHandsFreeVoiceAgent, type VoiceLang } from "@/lib/voice-agent";
import { MESSAGE_FIELD_CLASS, MESSAGE_PANEL_CLASS, type GuideTurn, type TaggedTrip } from "./types";

export function SafarSaathiDmView({
  session,
  initialLanguage,
  availableTrips,
  taggedTrip,
  setTaggedTrip,
}: {
  session: AuthSession;
  initialLanguage: VoiceLang;
  availableTrips: TaggedTrip[];
  taggedTrip: TaggedTrip | null;
  setTaggedTrip: (trip: TaggedTrip | null) => void;
}) {
  const [guideLang, setGuideLang] = useState<VoiceLang>(initialLanguage);
  const pendingTripQuestion = useRef("");
  const [guideDraft, setGuideDraft] = useState("");
  const [guideBusy, setGuideBusy] = useState(false);
  const [tripSearch, setTripSearch] = useState("");
  const [guideNotice, setGuideNotice] = useState("");
  const [guideTurns, setGuideTurns] = useState<GuideTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Namaste! Ask me directly in voice or text. Say a trip name like “check my Manali trip” or tap Live voice for hands-free chat.",
    },
  ]);
  const guideAbortRef = useRef<AbortController | null>(null);
  const sendGuideRef = useRef<(raw: string) => Promise<void>>(async () => {});
  const endRef = useRef<HTMLDivElement>(null);

  const cancelGuideRequest = useCallback(() => {
    if (guideAbortRef.current) {
      guideAbortRef.current.abort();
      guideAbortRef.current = null;
    }
    setGuideBusy(false);
  }, []);

  const guideVoice = useHandsFreeVoiceAgent({
    session,
    language: guideLang,
    onFinalUtterance: (spoken) => void sendGuideRef.current(spoken),
    onInterimTranscript: (interim) => setGuideDraft(interim),
    onInterrupt: cancelGuideRequest,
    onNotice: setGuideNotice,
  });

  useEffect(() => {
    return () => {
      cancelGuideRequest();
      guideVoice.interruptNow(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastTurnId = guideTurns.at(-1)?.id;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [lastTurnId]);

  function selectGuideTrip(trip: TaggedTrip, announce = true) {
    setTaggedTrip(trip);
    if (announce && pendingTripQuestion.current) {
      setGuideDraft(pendingTripQuestion.current);
      pendingTripQuestion.current = "";
      return;
    }
    if (announce) {
      const reply = `Got it — we're talking about ${trip.title}. What would you like to check?`;
      setGuideTurns((prev) => [...prev, { id: `ctx-${Date.now()}`, role: "assistant", text: reply }]);
      guideVoice.speak(reply, guideLang);
    }
  }

  const sendGuideMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;
      cancelGuideRequest();
      setGuideDraft("");
      setGuideNotice("");

      const userTurn: GuideTurn = { id: `u-${Date.now()}`, role: "user", text };
      const matched = matchTripsFromUtterance(text, availableTrips, taggedTrip?.id);

      let activeTrip = taggedTrip;
      let questionToAsk = text.replace(/#trip\b/gi, "").trim() || text;

      if (matched.intent === "list_trips") {
        const names = availableTrips.slice(0, 4).map((t) => t.title).join(", ");
        const reply = availableTrips.length
          ? `You have ${availableTrips.length} trip${availableTrips.length === 1 ? "" : "s"}: ${names}. Which one would you like to talk about?`
          : "You don't have any trips available yet. Create or open a trip first, then ask me here.";
        setGuideTurns((prev) => [
          ...prev,
          userTurn,
          { id: `pick-${Date.now()}`, role: "assistant", text: reply, showTripPicker: availableTrips.length > 0 },
        ]);
        guideVoice.speak(reply, guideLang);
        return;
      }

      if (matched.intent === "ambiguous") {
        const names = matched.matches.map((t) => t.title).join(" or ");
        const reply = `I found more than one match: ${names}. Which trip did you mean?`;
        setGuideTurns((prev) => [
          ...prev,
          userTurn,
          { id: `amb-${Date.now()}`, role: "assistant", text: reply, showTripPicker: true },
        ]);
        guideVoice.speak(reply, guideLang);
        return;
      }

      if (matched.intent === "select_trip") {
        activeTrip = matched.trip;
        setTaggedTrip(matched.trip);
        if (!matched.question) {
          const reply = `Switched to ${matched.trip.title}. What would you like to check or plan?`;
          setGuideTurns((prev) => [...prev, userTurn, { id: `ctx-${Date.now()}`, role: "assistant", text: reply }]);
          guideVoice.speak(reply, guideLang);
          return;
        }
        questionToAsk = matched.question;
      }

      if (!activeTrip) {
        pendingTripQuestion.current = questionToAsk;
        const names = availableTrips.slice(0, 3).map((t) => t.title).join(", ");
        const reply = availableTrips.length
          ? `Which trip should I check? You can say or tap ${names}.`
          : "You don't have any trips available yet. Create or open a trip first, then ask me here.";
        setGuideTurns((prev) => [
          ...prev,
          userTurn,
          { id: `pick-${Date.now()}`, role: "assistant", text: reply, showTripPicker: availableTrips.length > 0 },
        ]);
        guideVoice.speak(reply, guideLang);
        return;
      }

      setGuideTurns((prev) => [...prev, userTurn]);
      setGuideBusy(true);
      const controller = new AbortController();
      guideAbortRef.current = controller;
      try {
        const analysis = await askConcern(
          session,
          activeTrip.id,
          questionToAsk,
          guideLang,
          activeTrip.versionNumber,
          { signal: controller.signal, allowTripEdits: activeTrip.versionNumber === undefined }
        );
        if (controller.signal.aborted) return;
        const prefix =
          matched.intent === "select_trip" && taggedTrip?.id !== activeTrip.id
            ? `Checking ${activeTrip.title} — `
            : "";
        const reply = `${prefix}${analysis.answerSummary}`;
        setGuideTurns((prev) => [
          ...prev,
          { id: `a-${Date.now()}`, role: "assistant", text: reply, analysis },
        ]);
        guideVoice.speak(reply, guideLang);
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setGuideTurns((prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              role: "assistant",
              text: "Couldn’t check that trip right now. Please try again.",
            },
          ]);
          guideVoice.notifyAfterTurnError();
        }
      } finally {
        if (guideAbortRef.current === controller) {
          guideAbortRef.current = null;
          setGuideBusy(false);
        }
      }
    },
    [availableTrips, cancelGuideRequest, guideLang, guideVoice, session, setTaggedTrip, taggedTrip]
  );

  useEffect(() => {
    sendGuideRef.current = sendGuideMessage;
  }, [sendGuideMessage]);

  const matchingTrips = availableTrips.filter((t) =>
    `${t.title} ${t.destination}`.toLowerCase().includes(tripSearch.trim().toLowerCase())
  );
  const showInlinePicker = guideDraft.trim().toLowerCase() === "#trip";

  return (
    <section className={MESSAGE_PANEL_CLASS + " space-y-3.5"}>
      <div className="relative isolate overflow-hidden rounded-[22px] bg-[#141923] p-4 text-white">
        <div
          aria-hidden
          className={`absolute -bottom-14 -z-10 h-28 w-full rounded-[50%] bg-gradient-to-r from-[#EE7A44] via-[#FFA980] to-[#57B9AC] blur-2xl ${
            guideBusy || guideVoice.isSpeaking || guideVoice.listening ? "motion-safe:animate-pulse" : "opacity-50"
          }`}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {taggedTrip ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
                <Hash size={13} className="text-[#FFA980]" />
                <span className="max-w-[180px] truncate">{taggedTrip.title}</span>
                {taggedTrip.dates && <span className="text-white/70">· {taggedTrip.dates}</span>}
                <button
                  type="button"
                  aria-label="Clear tagged trip"
                  onClick={() => setTaggedTrip(null)}
                  className="ml-0.5 hover:opacity-75"
                >
                  <X size={13} />
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void sendGuideMessage("#trip")}
                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-[#FFA980] hover:bg-white/25"
              >
                <Hash size={13} />
                Tag a trip (#trip)
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={guideVoice.toggleHandsFree}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                guideVoice.handsFree ? "bg-[#C0392B] text-white" : "bg-white text-[#141923] hover:opacity-90"
              }`}
            >
              {guideVoice.handsFree ? <PhoneOff size={13} /> : <PhoneCall size={13} />}
              {guideVoice.handsFree ? "End call" : "Talk live"}
            </button>
            <button
              type="button"
              onClick={guideVoice.toggleVoiceReplies}
              aria-label={guideVoice.voiceEnabled ? "Mute voice replies" : "Enable voice replies"}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                guideVoice.voiceEnabled ? "bg-[#1D7A56] text-white" : "bg-white/15 text-white/80 hover:bg-white/25"
              }`}
            >
              {guideVoice.voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
          <div className="flex flex-wrap gap-1">
            {GUIDE_LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                onClick={() => {
                  guideVoice.interruptNow(false);
                  setGuideLang(l.code);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  guideLang === l.code ? "bg-white text-[#141923]" : "bg-white/10 text-white/80 hover:bg-white/20"
                }`}
              >
                {l.shortLabel}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-white/65">Voice &amp; text guide</span>
        </div>
      </div>

      <LiveVoice
        session={session}
        language={guideLang}
        tripId={taggedTrip?.id}
        versionNumber={taggedTrip?.versionNumber}
        compact
        onStart={() => {
          if (guideVoice.handsFree) guideVoice.toggleHandsFree();
          else guideVoice.interruptNow(false);
        }}
        onFallbackHandsFree={() => {
          if (!guideVoice.handsFree) guideVoice.toggleHandsFree();
        }}
      />

      <VoiceConversationBanner
        handsFree={guideVoice.handsFree}
        listening={guideVoice.listening}
        isSpeaking={guideVoice.isSpeaking}
        busy={guideBusy}
        interimText={guideVoice.listening ? guideDraft : undefined}
        contextLabel={taggedTrip ? taggedTrip.title : "Safar Saathi"}
        onInterrupt={() => guideVoice.interruptNow(true)}
        onEndCall={guideVoice.toggleHandsFree}
      />

      {guideNotice && (
        <p role="status" className="text-xs font-bold text-[#B85C14]">
          {guideNotice}
        </p>
      )}

      {taggedTrip && guideTurns.length <= 3 && (
        <div className="flex flex-wrap gap-1.5">
          {[
            "Check stay & Plan B",
            "Return timing & buffer",
            "Budget per person",
            "What checks are still open?",
          ].map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => void sendGuideMessage(prompt)}
              className="rounded-full border border-[#E7E3DC] bg-[#FAF8F5] px-3 py-1 text-xs font-bold text-[#123f42] transition hover:border-[#EE7A44] hover:bg-[#FFF4EA]"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      <div className="max-h-[52dvh] space-y-3 overflow-y-auto" aria-live="polite">
        {guideTurns.map((t) => (
          <div
            key={t.id}
            className={
              "w-fit max-w-[88%] rounded-2xl px-4 py-3 text-sm " +
              (t.role === "user"
                ? "ml-auto rounded-br-sm bg-[#123f42] text-white"
                : "rounded-bl-sm bg-[#FAF8F5] text-[#141923]")
            }
          >
            <p className="whitespace-pre-wrap">{t.text}</p>
            {t.analysis && (
              <SaathiAnalysisCard
                analysis={t.analysis}
                onFollowUp={(prompt) => void sendGuideMessage(prompt)}
              />
            )}
            {t.showTripPicker && availableTrips.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {availableTrips.map((trip) => (
                  <button
                    key={trip.id}
                    type="button"
                    onClick={() => selectGuideTrip(trip)}
                    className="rounded-full bg-[#EE7A44] px-3 py-1.5 text-xs font-bold text-white"
                  >
                    #{trip.title}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {guideBusy && <p className="text-xs font-semibold text-[#6B7280]">Safar Saathi is checking the plan…</p>}
        <div ref={endRef} />
      </div>

      {showInlinePicker && availableTrips.length > 0 && (
        <div className="flex flex-wrap gap-2 rounded-2xl bg-[#FAF8F5] p-3">
          <span className="w-full text-xs font-bold text-[#485565]">Select a trip to tag:</span>
          <input
            className="w-full rounded-xl bg-white px-3 py-2 text-sm"
            placeholder="Search trips"
            aria-label="Search trips"
            value={tripSearch}
            onChange={(event) => setTripSearch(event.target.value)}
          />
          {matchingTrips.map((trip) => (
            <button
              key={trip.id}
              type="button"
              onClick={() => {
                setTripSearch("");
                selectGuideTrip(trip);
              }}
              className="rounded-full bg-[#123f42] px-3 py-1 text-xs font-bold text-white"
            >
              #{trip.title}
            </button>
          ))}
        </div>
      )}

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void sendGuideMessage(guideDraft);
        }}
      >
        <button
          type="button"
          onClick={guideVoice.toggleMic}
          aria-label={guideVoice.listening ? "Send spoken message" : "Speak to SafarSaathi"}
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition ${
            guideVoice.listening
              ? "bg-[#1D7A56] text-white"
              : "bg-[#FCE0CE] text-[#B85C14] hover:opacity-90"
          }`}
        >
          {guideVoice.listening ? <Square size={18} /> : <Mic size={18} />}
        </button>
        <input
          className={MESSAGE_FIELD_CLASS + " min-w-0 flex-1 rounded-full px-4"}
          value={guideDraft}
          onChange={(e) => setGuideDraft(e.target.value.slice(0, 600))}
          placeholder={
            guideVoice.listening
              ? "Listening…"
              : taggedTrip
                ? `Ask about ${taggedTrip.title}…`
                : "Say or type a trip name, or #trip…"
          }
        />
        <button
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#123f42] text-white disabled:opacity-40"
          disabled={!guideDraft.trim()}
          aria-label="Send"
        >
          <Send size={18} />
        </button>
      </form>
    </section>
  );
}
