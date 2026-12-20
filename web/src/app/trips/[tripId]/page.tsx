"use client";

import { TripRoom } from "@/components/TripRoom";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import {
  activePlan,
  calculateCost,
  formatMoney,
  getRegionByCode,
  type ConcernAnalysis,
  type Feedback,
  type Trip,
  type Version,
  type VoiceLanguageCode,
} from "@jaaukya/shared";
import {
  ArrowLeft,
  Bus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  HelpCircle,
  Hotel,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { FamilyProposals } from "@/components/FamilyProposals";
import { ParentCompanionChat } from "@/components/ParentCompanionChat";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import type { AuthSession } from "@/lib/auth";
import {
  askConcern,
  fetchProposalDetail,
  fetchTripPlanForPreview,
  submitParentFeedback,
  type ProposalDetailResponse,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";
import { startLiveVoiceCapture, type LiveVoiceController } from "@/lib/transcribe";

const SLIDE_TITLES = [
  "Why",
  "Group",
  "Plan",
  "Quotes",
  "Checks",
  "Updates",
] as const;

const LANGUAGES: Array<{ code: VoiceLanguageCode; label: string }> = [
  { code: "hi-IN", label: "हिन्दी" },
  { code: "en-IN", label: "English" },
  { code: "bn-IN", label: "বাংলা" },
];

function wrapTripAsPreviewVersion(trip: Trip): ProposalDetailResponse {
  const version: Version = {
    number: Math.max(1, trip.versions[trip.versions.length - 1]?.number ?? 1),
    recipient: "Trip Plan",
    note: trip.reason,
    promise: "Checklist & itinerary preview",
    date: trip.dates,
    trip,
    feedback: [],
    revoked: false,
    costs: true,
  };
  return {
    version,
    previousVersionNumber: null,
    diffSincePrevious: null,
    updates: trip.checkIns.map((msg, idx) => ({
      id: `chk-${idx}`,
      authorName: trip.members[0]?.name ?? "Traveler",
      kind: "custom",
      message: msg,
      createdAt: new Date().toISOString(),
    })),
  };
}

function TripDetailRoute({ session }: { session: AuthSession }) {
  const params = useParams<{ tripId: string }>();
  const search = useSearchParams();
  const tripId = params.tripId;
  const isPreviewMode = search.get("mode") === "preview" || !search.get("v");
  const isSharedSnapshot = search.get("mode") === "shared" && !isPreviewMode;
  const versionNum = Number(search.get("v") ?? "1");
  return (
    <TripDetailContent
      key={`${tripId}:${isPreviewMode}:${isSharedSnapshot}:${versionNum}`}
      session={session}
      tripId={tripId}
      isPreviewMode={isPreviewMode}
      isSharedSnapshot={isSharedSnapshot}
      versionNum={versionNum}
    />
  );
}

function TripDetailContent({
  session,
  tripId,
  isPreviewMode,
  isSharedSnapshot,
  versionNum,
}: {
  session: AuthSession;
  tripId: string;
  isPreviewMode: boolean;
  isSharedSnapshot: boolean;
  versionNum: number;
}) {
  const [data, setData] = useState<ProposalDetailResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [slide, setSlide] = useState(0);

  // Voice & Q&A state
  const [lang, setLang] = useState<VoiceLanguageCode>("hi-IN");
  const [draft, setDraft] = useState("");
  const [sendingDraft, setSendingDraft] = useState(false);
  const [question, setQuestion] = useState("");
  const [listening, setListening] = useState(false);
  const [asking, setAsking] = useState(false);
  const [analysis, setAnalysis] = useState<ConcernAnalysis | null>(null);
  const [voiceError, setVoiceError] = useState("");
  const [feedbackLog, setFeedbackLog] = useState<Feedback[]>([]);
  const [feedbackError, setFeedbackError] = useState("");
  const [sentBanner, setSentBanner] = useState("");
  const voiceRef = useRef<LiveVoiceController | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setLoadError("");
    setSlide(0);
    setAnalysis(null);
    setFeedbackError("");
    setSentBanner("");

    const loader = isPreviewMode
      ? fetchTripPlanForPreview(session, tripId).then(wrapTripAsPreviewVersion)
      : fetchProposalDetail(session, tripId, versionNum);

    loader
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setFeedbackLog(res.version.feedback);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      });
    return () => { cancelled = true; };
  }, [session, tripId, versionNum, isPreviewMode]);

  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
      voiceRef.current?.stop();
      voiceRef.current = null;
    };
  }, []);

  function speak(text: string, language: string) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setVoiceError("Reading aloud isn’t available on this device.");
      return;
    }
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = language === "hinglish" ? "hi-IN" : language;
    speech.rate = 0.92;
    speech.onerror = event => {
      if (!["canceled","interrupted"].includes(event.error)) setVoiceError("Couldn’t read aloud. Check your device’s voice settings.");
    };
    window.speechSynthesis.speak(speech);
  }

  async function toggleMic() {
    window.speechSynthesis?.cancel();
    setVoiceError("");
    if (listening) {
      voiceRef.current?.stop();
      voiceRef.current = null;
      setListening(false);
      return;
    }
    if (!session) return;
    try {
      setListening(true);
      voiceRef.current = await startLiveVoiceCapture({
        session,
        languageCode: lang,
        onTranscript: (text) => setQuestion(text),
        onError: (msg) => {
          setVoiceError(msg);
          setListening(false);
        },
      });
    } catch (err) {
      setVoiceError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.voiceUnavailable));
      setListening(false);
    }
  }

  async function handleAsk(customPrompt?: string) {
    const text = (customPrompt ?? question).trim();
    if (!text || !session || !data) return;
    window.speechSynthesis?.cancel();
    setAnalysis(null);
    setAsking(true);
    setVoiceError("");
    setSentBanner("");
    try {
      const res = await askConcern(
        session,
        tripId,
        text,
        lang,
        isPreviewMode ? undefined : data.version.number
      );
      setAnalysis(res);
    } catch (err) {
      setVoiceError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.checkPlanFailed));
    } finally {
      setAsking(false);
    }
  }

  async function handleSendFeedback(
    action: "Ask" | "Change" | "Looks good" | "Let’s talk",
    item: string,
    text: string
  ) {
    if (!session || !data) return false;
    setFeedbackError("");
    try {
      const saved = await submitParentFeedback(session, tripId, data.version.number, {
        action,
        item,
        text,
      });
      setFeedbackLog((prev) => [...prev, saved]);
      setSentBanner("Your message was sent to the organiser.");
      return true;
    } catch (err) {
      setFeedbackError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.feedbackFailed));
      return false;
    }
  }

  if (loadError) {
    return (
      <main id="main-content" className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center p-6 text-center">
        <div className="rounded-[28px] bg-white p-7 shadow-xs">
          <p role="alert" className="text-sm font-bold text-[#B85C14]">
            {loadError}
          </p>
          <Link
            href="/"
            className="mt-4 inline-block rounded-full bg-[#141923] px-6 py-2.5 text-xs font-bold text-white"
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main id="main-content" className="mx-auto flex min-h-dvh max-w-lg items-center justify-center p-6 text-sm text-[#6B7280]">
        Loading trip plan…
      </main>
    );
  }

  const { version, previousVersionNumber, diffSincePrevious, updates } = data;
  const trip = version.trip;
  const plan = activePlan(trip);
  const cost = version.costs ? calculateCost(trip) : null;
  const slideTitles = version.costs ? SLIDE_TITLES : SLIDE_TITLES.filter((title) => title !== "Quotes");
  const activeSlide = slideTitles[slide];
  const answeredCount = trip.tasks.filter((t) => t.frozenStatus === "Answered").length;
  const region = trip.regionCode ? getRegionByCode(trip.regionCode) : undefined;
  const canSendFeedback = !isPreviewMode && !isSharedSnapshot && !version.revoked;

  return (
    <main id="main-content" className="mx-auto min-h-dvh max-w-lg bg-[#FAF8F5] pb-16">
      {/* Destination hero */}
      <div className="relative h-64 w-full overflow-hidden bg-[#EAF4F4]">
        {region ? (
          <div className="h-full w-full">
            <RegionVectorArt
              region={region}
              variant="banner"
              decorative={false}
              className="h-full w-full rounded-none border-0"
            />
          </div>
        ) : (
          <img
            src={`/trips/trip${trip.art >= 0 && trip.art <= 3 ? trip.art : 0}.webp`}
            alt={trip.destination}
            className="h-full w-full object-cover"
          />
        )}
        <div className="absolute inset-x-4 top-4 flex items-center justify-between">
          <Link
            href={isSharedSnapshot ? `/trips/${encodeURIComponent(tripId)}?mode=preview#family-proposals-title` : "/"}
            aria-label={isSharedSnapshot ? "Back to proposal history" : "Back to home"}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#141923] shadow-sm"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <span className="rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-bold text-[#141923] shadow-sm">
            {isPreviewMode ? "Trip Plan Preview" : `For ${version.recipient} · v${version.number}`}
          </span>
        </div>
      </div>

      {/* Overlapping rounded sheet */}
      <section className="relative -mt-7 rounded-t-[32px] bg-[#FAF8F5] px-5 pt-6">
        <div className="text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-[#141923]">{trip.title}</h1>
          <p className="mt-1 text-sm font-medium text-[#6B7280]">
            {trip.origin} → {trip.destination} · {trip.dates}
          </p>
        </div>

        {isPreviewMode && (
          <FamilyProposals
            session={session}
            trip={trip}
            refreshTrip={async () => {
              const latest = await fetchTripPlanForPreview(session, tripId);
              setData(wrapTripAsPreviewVersion(latest));
            }}
          />
        )}

        {isPreviewMode && <TripRoom key={session.sub + tripId} session={session} id={tripId} regionCode={trip.regionCode} />}

        {/* Two side-by-side compact cards */}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-[22px] bg-[#EAF4F4] p-4">
            <p className="text-xs font-semibold text-[#6B7280]">Planned route</p>
            <p className="mt-1 text-base font-extrabold text-[#141923]">
              {trip.origin} → {trip.destination}
            </p>
            <p className="mt-2 text-xs text-[#6B7280]">
              {plan.nights} nights · {plan.itinerary.length} planned stops
            </p>
          </div>
          <div className="rounded-[22px] bg-[#FFF4EA] p-4">
            <p className="text-xs font-semibold text-[#6B7280]">Trip snapshot</p>
            <p className="mt-1 text-2xl font-extrabold text-[#141923]">
              {cost ? (cost.shares[0] ? formatMoney(cost.shares[0]) : "Pending") : "Costs hidden"}
            </p>
            <p className="mt-1 text-xs text-[#6B7280]">
              {answeredCount}/{trip.tasks.length} checks answered
            </p>
          </div>
        </div>

        {/* What Changed since previous version */}
        {previousVersionNumber && diffSincePrevious && (
          <div className="mt-4 rounded-[22px] bg-white p-4 shadow-xs">
            <p className="text-xs font-extrabold uppercase tracking-wide text-[#EE7A44]">
              What changed since v{previousVersionNumber}
            </p>
            <div className="mt-2 space-y-1.5 text-sm">
              {diffSincePrevious.changed.slice(0, 3).map((line) => (
                <p key={line} className="text-[#141923]">• {line}</p>
              ))}
              {diffSincePrevious.again.map((q) => (
                <p key={q} className="flex items-center gap-1.5 font-semibold text-[#B85C14]">
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Check again: {q}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Slide navigation pills */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {slideTitles.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setSlide(idx)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold transition ${
                slide === idx
                  ? "bg-[#141923] text-white"
                  : "bg-white text-[#6B7280] hover:bg-[#FCE0CE]"
              }`}
            >
              {idx + 1}. {label}
            </button>
          ))}
        </div>

        {/* Active Slide Card */}
        <div className="mt-3 rounded-[28px] bg-white p-5 shadow-xs">
          {activeSlide === "Why" && (
            <div>
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Why we want to go</p>
              <p className="mt-2 text-lg font-bold text-[#141923]">{version.note || "No message was included."}</p>
              {version.promise && (
                <p className="mt-4 rounded-2xl bg-[#EAF6F0] p-3.5 text-sm text-[#141923]">
                  <strong className="font-bold">Update plan:</strong> {version.promise}
                </p>
              )}
            </div>
          )}

          {activeSlide === "Group" && (
            <div>
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Who’s coming</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {trip.members.map((m, i) => (
                  <span
                    key={`${m.name}-${i}`}
                    className="inline-flex items-center gap-2 rounded-full bg-[#EAF4F4] px-3.5 py-2 text-sm font-bold text-[#141923]"
                  >
                    <Users className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
                    {m.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {activeSlide === "Plan" && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Itinerary & backup</p>
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3 py-1.5">
                  <Hotel className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" /> {plan.stay || "Stay TBD"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4F4] px-3 py-1.5">
                  <Bus className="h-3.5 w-3.5 text-[#141923]" aria-hidden="true" /> {plan.bus} · {plan.departure}
                </span>
              </div>
              <ul className="space-y-2 pt-1 text-sm">
                {plan.itinerary.map((stop, idx) => (
                  <li key={idx} className="flex items-center gap-3">
                    <span className="w-16 text-xs font-bold text-[#6B7280]">
                      Day {stop.day} · {stop.time}
                    </span>
                    <span className="h-2 w-2 rounded-full bg-[#EE7A44]" />
                    <span className="font-semibold text-[#141923]">{stop.title}</span>
                  </li>
                ))}
              </ul>
              {plan.backup && (
                <p className="rounded-2xl bg-[#EAF6F0] p-3 text-xs font-semibold text-[#141923]">
                  Indoor backup: {plan.backup}
                </p>
              )}
            </div>
          )}

          {activeSlide === "Quotes" && cost && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Quoted expenses</p>
              <p className="text-2xl font-extrabold text-[#141923]">
                {cost.shares[0] ? `${formatMoney(cost.shares[0])} each` : "Quotes pending"}
              </p>
              <div className="divide-y divide-[#F3F4F6] text-sm">
                {plan.prices.map((pr, i) => (
                  <div key={i} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-bold text-[#141923]">{pr.label}</p>
                      <p className="text-xs text-[#6B7280]">
                        {pr.unit} {pr.date ? `· Quoted ${pr.date}` : ""}
                      </p>
                    </div>
                    <span className={`font-bold ${pr.amount !== null ? "text-[#141923]" : "text-[#B85C14]"}`}>
                      {pr.amount !== null ? formatMoney(pr.amount) : "Pending quote"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeSlide === "Checks" && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-[#EE7A44]">
                Group checklist ({answeredCount} of {trip.tasks.length} answered)
              </p>
              {trip.tasks.map((task) => {
                const st = task.frozenStatus ?? "Open";
                const ans = task.answers[task.answers.length - 1];
                return (
                  <div key={task.id} className="rounded-2xl bg-[#FAF8F5] p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-[#141923]">{task.question}</p>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          st === "Answered"
                            ? "bg-[#EAF6F0] text-[#1D7A56]"
                            : "bg-[#FFF4EA] text-[#B85C14]"
                        }`}
                      >
                        {st}
                      </span>
                    </div>
                    {ans && (
                      <p className="mt-1.5 text-xs text-[#6B7280]">
                        {ans.text} · <strong className="text-[#141923]">{ans.owner}</strong> ({ans.date})
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {activeSlide === "Updates" && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Recent updates</p>
              {updates.length === 0 ? (
                <p className="text-sm text-[#6B7280]">No travel check-ins posted yet.</p>
              ) : (
                updates.map((u) => (
                  <div key={u.id} className="rounded-2xl bg-[#EAF4F4] p-3.5 text-sm">
                    <p className="font-bold text-[#141923]">{u.authorName}</p>
                    <p className="mt-0.5 text-[#141923]">{u.message}</p>
                    <p className="mt-1 inline-flex items-center gap-1 text-xs text-[#6B7280]">
                      <Clock className="h-3 w-3" aria-hidden="true" /> {new Date(u.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-[#F3F4F6] pt-4">
            <button
              type="button"
              disabled={slide === 0}
              onClick={() => setSlide((s) => Math.max(0, s - 1))}
              className="inline-flex items-center gap-1 rounded-full bg-[#F1F3F5] px-4 py-2 text-xs font-bold text-[#141923] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Prev
            </button>
            <span className="text-xs font-semibold text-[#6B7280]">
              {slide + 1} / {slideTitles.length}
            </span>
            <button
              type="button"
              disabled={slide === slideTitles.length - 1}
              onClick={() => setSlide((s) => Math.min(slideTitles.length - 1, s + 1))}
              className="inline-flex items-center gap-1 rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Multilingual Voice + Grounded Q&A */}
        <section className="mt-5 rounded-[28px] bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
              <h2 className="text-base font-extrabold text-[#141923]">Ask SafarSaathi</h2>
            </div>
            <div className="flex gap-1.5">
              {LANGUAGES.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setLang(item.code)}
                  className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                    lang === item.code
                      ? "bg-[#141923] text-white"
                      : "bg-[#F1F3F5] text-[#6B7280]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={toggleMic}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition ${
                listening ? "animate-pulse bg-[#B85C14]" : "bg-[#EE7A44]"
              }`}
              aria-label="Speak question"
            >
              {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
            <label htmlFor="ask-plan-input" className="visually-hidden">
              Ask about this plan
            </label>
            <input
              id="ask-plan-input"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                lang === "bn-IN"
                  ? "হোটেলে হিটার আছে কি?"
                  : lang === "hi-IN"
                    ? "Hotel mein heater hai kya?"
                    : version.costs ? "Ask about stay, bus, budget…" : "Ask about the stay or itinerary…"
              }
              className="min-w-0 flex-1 rounded-full bg-[#F1F3F5] px-4 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
            />
            <button
              type="button"
              disabled={asking || !question.trim()}
              onClick={() => handleAsk()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#141923] text-white disabled:opacity-40"
              aria-label="Ask"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* One-tap multilingual demo prompts */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {[
              "Hotel mein heater hai?",
              "সন্ধ্যা পাঁচটার মধ্যে ফিরে এসো",
              "What is the return fare?",
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setQuestion(sample);
                  void handleAsk(sample);
                }}
                className="rounded-full bg-[#FAF8F5] px-3 py-1 text-xs font-medium text-[#6B7280] hover:bg-[#FCE0CE] hover:text-[#141923]"
              >
                {sample}
              </button>
            ))}
          </div>

          {voiceError && (
            <p role="alert" className="mt-2 text-xs font-medium text-[#B85C14]">
              {voiceError}
            </p>
          )}

          {analysis && (
            <div className="mt-4 rounded-2xl bg-[#FFF4EA] p-4">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="inline-flex items-center gap-1 text-[#141923]">
                  {analysis.groundingStatus === "RECORDED" ? (
                    <CheckCircle2 className="h-4 w-4 text-[#1D7A56]" aria-hidden="true" />
                  ) : (
                    <HelpCircle className="h-4 w-4 text-[#B85C14]" aria-hidden="true" />
                  )}
                  {{ RECORDED: "From the plan", UNCONFIRMED: "Still to confirm", NEEDS_RECHECK: "Worth checking again", TIMING_CONFLICT: "Times overlap" }[analysis.groundingStatus]}
                </span>
                <span className="text-[#6B7280]">
                  <button type="button" disabled={listening} onClick={() => speak(analysis.answerSummary, analysis.language)}>Read aloud</button>
                </span>
              </div>
              <p className="mt-2 text-sm font-semibold text-[#141923]">{analysis.answerSummary}</p>

              {analysis.citations.map((cit) => (
                <p key={cit.taskId} className="mt-2 rounded-xl bg-white p-2.5 text-xs text-[#6B7280]">
                  <strong className="text-[#141923]">{cit.owner}</strong> ({cit.date}) · {cit.source}
                </p>
              ))}

              {analysis.suggestedChangePreview && (
                <div className="mt-2.5 rounded-xl bg-white p-3 text-xs">
                  <p className="font-bold text-[#141923]">
                    {analysis.suggestedChangePreview.currentValue} →{" "}
                    {analysis.suggestedChangePreview.requestedValue}
                  </p>
                  <p className="mt-1 text-[#B85C14]">{analysis.suggestedChangePreview.impactNote}</p>
                </div>
              )}

              {canSendFeedback && analysis.suggestedChecklistTask && (
                <button
                  type="button"
                  onClick={() =>
                    handleSendFeedback(
                      analysis.suggestedChangePreview ? "Change" : "Ask",
                      analysis.suggestedChecklistTask!.item,
                      analysis.suggestedChecklistTask!.question
                    )
                  }
                  className="mt-3 rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white"
                >
                  Ask the organiser
                </button>
              )}
            </div>
          )}

          <div className="mt-3 flex flex-wrap gap-4 text-sm font-bold">
            <button type="button" disabled={listening} onClick={()=>speak({
              "en-IN": "Let’s look at the proposed trip together. ",
              "hi-IN": "आइए, साथ में यात्रा की योजना समझते हैं। ",
              "bn-IN": "চলুন, একসঙ্গে ভ্রমণের পরিকল্পনা দেখে নিই। ",
            }[lang] + [trip.title,trip.destination,trip.dates,plan.stay,plan.bus,plan.departure,version.note].filter(Boolean).join(". "),lang)}>Read plan aloud</button>
            <button type="button" onClick={() => window.speechSynthesis?.cancel()}>Stop reading</button>
          </div>
          {canSendFeedback && (
            <>
              <div className="mt-4 rounded-2xl bg-[#FAF8F5] p-4">
                <h3 className="font-bold">What would you change?</h3>
                <p className="my-2 text-sm">This draft stays on this page until you send it. Leaving clears it. Your suggestions won’t change any bookings.</p>
                <div className="flex flex-wrap gap-2">
                  {["Daytime travel", "A different stay", "Lower expenses", "Earlier return"].map(choice =>
                    <button key={choice} type="button" disabled={sendingDraft}
                      className="rounded-full border bg-white px-3 py-2 text-xs"
                      onClick={()=>setDraft(old=>[old,choice].filter(Boolean).join("\n").slice(0,500))}>{choice}</button>)}
                  {question.trim() && <button type="button" disabled={sendingDraft} className="text-xs font-bold"
                    onClick={()=>setDraft(old=>[old,question.trim()].filter(Boolean).join("\n").slice(0,500))}>Include my question</button>}
                </div>
                <textarea className="my-3 w-full rounded-xl border bg-white p-3 text-sm" rows={4}
                  aria-label="Private suggestions" disabled={sendingDraft} maxLength={500}
                  value={draft} onChange={e=>setDraft(e.target.value)} />
                <button type="button" disabled={sendingDraft || !draft.trim()}
                  className="rounded-full bg-[#141923] px-4 py-2 text-sm text-white disabled:opacity-50"
                  onClick={async()=>{
                    setSendingDraft(true);
                    try { if (await handleSendFeedback("Change","Plan",draft.trim())) setDraft(""); }
                    finally { setSendingDraft(false); }
                  }}>Send suggestions to the organiser</button>
              </div>
              <div className="mt-4 flex gap-2 border-t border-[#F3F4F6] pt-4">
                <button
                  type="button"
                  onClick={() =>
                    handleSendFeedback(
                      "Looks good",
                      "Plan",
                      "I’m comfortable with this plan."
                    )
                  }
                  className="flex-1 rounded-full bg-[#EAF6F0] py-2.5 text-xs font-extrabold text-[#1D7A56]"
                >
                  Looks good
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleSendFeedback(
                      "Let’s talk",
                      "Plan",
                      "Can we talk through the plan together?"
                    )
                  }
                  className="flex-1 rounded-full bg-[#FCE0CE] py-2.5 text-xs font-extrabold text-[#B85C14]"
                >
                  Let’s talk
                </button>
              </div>
              {feedbackError && (
                <p role="alert" className="mt-2 text-center text-xs font-bold text-[#B85C14]">
                  {feedbackError}
                </p>
              )}
              {sentBanner && (
                <p role="status" className="mt-2 text-center text-xs font-bold text-[#1D7A56]">
                  {sentBanner}
                </p>
              )}

              {feedbackLog.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-[#F3F4F6] pt-3">
                  <p className="text-xs font-bold text-[#6B7280]">Your notes on v{version.number}</p>
                  {feedbackLog.map((fb, idx) => (
                    <div key={idx} className="rounded-xl bg-[#FAF8F5] p-2.5 text-xs">
                      <span className="font-bold text-[#EE7A44]">{fb.action}</span> · {fb.item} —{" "}
                      {fb.text}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {region && (
            <div className="mt-4 border-t border-[#F3F4F6] pt-3 text-center">
              <Link
                href={`/regions/${region.slug}`}
                className="text-xs font-bold text-[#EE7A44] hover:underline"
              >
                Explore spots & community tips in {region.name} →
              </Link>
            </div>
          )}
        </section>

        <div className="mt-5">
          <ParentCompanionChat
            session={session}
            tripId={tripId}
            tripTitle={trip.title}
            versionNumber={isPreviewMode ? undefined : version.number}
          />
        </div>
      </section>
    </main>
  );
}

export default function TripDetailPage() {
  return (
    <AuthGate>
      {({ session }) => (
        <Suspense
          fallback={
            <main id="main-content" className="mx-auto flex min-h-dvh max-w-lg items-center justify-center p-6 text-sm text-[#6B7280]">
              Loading trip plan…
            </main>
          }
        >
          <TripDetailRoute session={session} />
        </Suspense>
      )}
    </AuthGate>
  );
}
