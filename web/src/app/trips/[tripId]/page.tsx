"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import {
  activePlan,
  calculateCost,
  formatMoney,
  type ConcernAnalysis,
  type Feedback,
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
import { loadSession, signInDemo, type CognitoSession } from "@/lib/auth";
import {
  askConcern,
  fetchProposalDetail,
  submitParentFeedback,
  type ProposalDetailResponse,
} from "@/lib/api";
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

function FamilyProposalContent() {
  const params = useParams<{ tripId: string }>();
  const search = useSearchParams();
  const tripId = params.tripId;
  const versionNum = Number(search.get("v") ?? "2");

  const [session, setSession] = useState<CognitoSession | null>(null);
  const [data, setData] = useState<ProposalDetailResponse | null>(null);
  const [slide, setSlide] = useState(0);

  // Mum Asked voice & Bedrock state
  const [lang, setLang] = useState<VoiceLanguageCode>("hi-IN");
  const [question, setQuestion] = useState("");
  const [listening, setListening] = useState(false);
  const [asking, setAsking] = useState(false);
  const [analysis, setAnalysis] = useState<ConcernAnalysis | null>(null);
  const [voiceError, setVoiceError] = useState("");
  const [feedbackLog, setFeedbackLog] = useState<Feedback[]>([]);
  const [sentBanner, setSentBanner] = useState("");
  const voiceRef = useRef<LiveVoiceController | null>(null);

  useEffect(() => {
    const active = loadSession() ?? signInDemo("Mum");
    setSession(active);
    fetchProposalDetail(active, tripId, versionNum).then((res) => {
      setData(res);
      setFeedbackLog(res.version.feedback);
    });
  }, [tripId, versionNum]);

  async function toggleMic() {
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
      setVoiceError(err instanceof Error ? err.message : "Mic unavailable.");
      setListening(false);
    }
  }

  async function handleAsk(customPrompt?: string) {
    const text = (customPrompt ?? question).trim();
    if (!text || !session || !data) return;
    setAsking(true);
    setVoiceError("");
    setSentBanner("");
    try {
      const res = await askConcern(session, tripId, data.version, text, lang);
      setAnalysis(res);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "Could not check plan.");
    } finally {
      setAsking(false);
    }
  }

  async function handleSendFeedback(
    action: "Ask" | "Change" | "Looks good" | "Let’s talk",
    item: string,
    text: string
  ) {
    if (!session || !data) return;
    const saved = await submitParentFeedback(session, tripId, data.version.number, {
      action,
      item,
      text,
    });
    setFeedbackLog((prev) => [...prev, saved]);
    setSentBanner(`Sent "${action}" to the group.`);
  }

  if (!data) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg items-center justify-center p-6 text-sm text-[#6B7280]">
        Loading family proposal…
      </main>
    );
  }

  const { version, previousVersionNumber, diffSincePrevious, updates } = data;
  const trip = version.trip;
  const plan = activePlan(trip);
  const cost = calculateCost(trip);
  const answeredCount = trip.tasks.filter((t) => t.frozenStatus === "Answered").length;

  return (
    <main className="mx-auto min-h-screen max-w-lg bg-[#F7F8FA] pb-16">
      {/* Full-bleed destination hero matching reference mockup */}
      <div className="relative h-64 w-full overflow-hidden">
        <img
          src={`/trips/trip${trip.art >= 0 && trip.art <= 3 ? trip.art : 0}.webp`}
          alt={trip.destination}
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-x-4 top-4 flex items-center justify-between">
          <Link
            href="/"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#141923] shadow-sm"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <span className="rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-bold text-[#141923] shadow-sm">
            For {version.recipient} · v{version.number}
          </span>
        </div>
      </div>

      {/* Overlapping rounded white sheet */}
      <section className="-mt-7 relative rounded-t-[32px] bg-[#F7F8FA] px-5 pt-6">
        <div className="text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-[#141923]">{trip.title}</h1>
          <p className="mt-1 text-sm font-medium text-[#6B7280]">
            {trip.origin} → {trip.destination} · {trip.dates}
          </p>
        </div>

        {/* Two side-by-side compact cards (Zero weather APIs!) */}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-[22px] bg-[#E6F3F6] p-4">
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
              {cost.shares[0] ? formatMoney(cost.shares[0]) : "Pending"}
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
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" /> Check again: {q}
                </p>
              ))}
            </div>
          </div>
        )}

        {/* Slide navigation pills */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          {SLIDE_TITLES.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setSlide(idx)}
              className={`shrink-0 rounded-full px-4 py-2 text-xs font-bold transition ${
                slide === idx
                  ? "bg-[#141923] text-white"
                  : "bg-white text-[#6B7280] hover:bg-[#FCE2D2]"
              }`}
            >
              {idx + 1}. {label}
            </button>
          ))}
        </div>

        {/* Active Proposal Slide Card */}
        <div className="mt-3 rounded-[28px] bg-white p-5 shadow-xs">
          {slide === 0 && (
            <div>
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Why we want to go</p>
              <p className="mt-2 text-lg font-bold text-[#141923]">{version.note || trip.reason}</p>
              {version.promise && (
                <p className="mt-4 rounded-2xl bg-[#EAF6F0] p-3.5 text-sm text-[#141923]">
                  <strong className="font-bold">Update plan:</strong> {version.promise}
                </p>
              )}
            </div>
          )}

          {slide === 1 && (
            <div>
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Who’s coming</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {trip.members.map((m, i) => (
                  <span
                    key={`${m.name}-${i}`}
                    className="inline-flex items-center gap-2 rounded-full bg-[#E6F3F6] px-3.5 py-2 text-sm font-bold text-[#141923]"
                  >
                    <Users className="h-3.5 w-3.5 text-[#EE7A44]" />
                    {m.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {slide === 2 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Itinerary & backup</p>
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3 py-1.5">
                  <Hotel className="h-3.5 w-3.5 text-[#EE7A44]" /> {plan.stay || "Stay TBD"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6F3F6] px-3 py-1.5">
                  <Bus className="h-3.5 w-3.5 text-[#141923]" /> {plan.bus} · {plan.departure}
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

          {slide === 3 && (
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

          {slide === 4 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-[#EE7A44]">
                Group checklist ({answeredCount} of {trip.tasks.length} answered)
              </p>
              {trip.tasks.map((task) => {
                const st = task.frozenStatus ?? "Open";
                const ans = task.answers[task.answers.length - 1];
                return (
                  <div key={task.id} className="rounded-2xl bg-[#F7F8FA] p-3.5">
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

          {slide === 5 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase text-[#EE7A44]">Recent updates</p>
              {updates.length === 0 ? (
                <p className="text-sm text-[#6B7280]">No travel check-ins posted yet.</p>
              ) : (
                updates.map((u) => (
                  <div key={u.id} className="rounded-2xl bg-[#E6F3F6] p-3.5 text-sm">
                    <p className="font-bold text-[#141923]">{u.authorName}</p>
                    <p className="mt-0.5 text-[#141923]">{u.message}</p>
                    <p className="mt-1 inline-flex items-center gap-1 text-xs text-[#6B7280]">
                      <Clock className="h-3 w-3" /> {new Date(u.createdAt).toLocaleString()}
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
              className="inline-flex items-center gap-1 rounded-full bg-[#F3F4F6] px-4 py-2 text-xs font-bold text-[#141923] disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" /> Prev
            </button>
            <span className="text-xs font-semibold text-[#6B7280]">
              {slide + 1} / {SLIDE_TITLES.length}
            </span>
            <button
              type="button"
              disabled={slide === SLIDE_TITLES.length - 1}
              onClick={() => setSlide((s) => Math.min(SLIDE_TITLES.length - 1, s + 1))}
              className="inline-flex items-center gap-1 rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mum Asked — Multilingual Voice (Amazon Transcribe) + Grounded Bedrock Q&A */}
        <section className="mt-5 rounded-[28px] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#EE7A44]" />
              <h2 className="text-base font-extrabold text-[#141923]">Ask about this plan</h2>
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
                      : "bg-[#F3F4F6] text-[#6B7280]"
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
                listening ? "bg-[#B85C14] animate-pulse" : "bg-[#EE7A44]"
              }`}
              aria-label="Speak question"
            >
              {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                lang === "bn-IN"
                  ? "হোটেলে হিটার আছে কি?"
                  : lang === "hi-IN"
                    ? "Hotel mein heater hai kya?"
                    : "Ask about stay, bus, budget…"
              }
              className="flex-1 rounded-full bg-[#F3F4F6] px-4 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
            />
            <button
              type="button"
              disabled={asking || !question.trim()}
              onClick={() => handleAsk()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#141923] text-white disabled:opacity-40"
              aria-label="Ask"
            >
              <Send className="h-4 w-4" />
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
                className="rounded-full bg-[#F7F8FA] px-3 py-1 text-xs font-medium text-[#6B7280] hover:bg-[#FCE2D2] hover:text-[#141923]"
              >
                {sample}
              </button>
            ))}
          </div>

          {voiceError && <p className="mt-2 text-xs font-medium text-[#B85C14]">{voiceError}</p>}

          {analysis && (
            <div className="mt-4 rounded-2xl bg-[#FFF4EA] p-4">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="inline-flex items-center gap-1 text-[#141923]">
                  {analysis.groundingStatus === "RECORDED" ? (
                    <CheckCircle2 className="h-4 w-4 text-[#1D7A56]" />
                  ) : (
                    <HelpCircle className="h-4 w-4 text-[#B85C14]" />
                  )}
                  {analysis.groundingStatus.replace("_", " ")}
                </span>
                <span className="text-[#6B7280]">{analysis.modelSource}</span>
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

              {analysis.suggestedChecklistTask && (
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
                  Request group confirmation
                </button>
              )}
            </div>
          )}

          {/* Quick Parent Response Pills */}
          <div className="mt-4 flex gap-2 border-t border-[#F3F4F6] pt-4">
            <button
              type="button"
              onClick={() =>
                handleSendFeedback("Looks good", "Plan", `Proposal v${version.number} looks thoughtfully planned.`)
              }
              className="flex-1 rounded-full bg-[#EAF6F0] py-2.5 text-xs font-extrabold text-[#1D7A56]"
            >
              Looks good
            </button>
            <button
              type="button"
              onClick={() =>
                handleSendFeedback("Let’s talk", "Plan", "Let’s discuss the remaining open checks tonight.")
              }
              className="flex-1 rounded-full bg-[#FCE2D2] py-2.5 text-xs font-extrabold text-[#B85C14]"
            >
              Let’s talk
            </button>
          </div>
          {sentBanner && <p className="mt-2 text-center text-xs font-bold text-[#1D7A56]">{sentBanner}</p>}

          {feedbackLog.length > 0 && (
            <div className="mt-4 space-y-2 border-t border-[#F3F4F6] pt-3">
              <p className="text-xs font-bold text-[#6B7280]">Your notes on v{version.number}</p>
              {feedbackLog.map((fb, idx) => (
                <div key={idx} className="rounded-xl bg-[#F7F8FA] p-2.5 text-xs">
                  <span className="font-bold text-[#EE7A44]">{fb.action}</span> · {fb.item} — {fb.text}
                </div>
              ))}
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

export default function FamilyProposalPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen max-w-lg items-center justify-center p-6 text-sm text-[#6B7280]">
          Loading family proposal…
        </main>
      }
    >
      <FamilyProposalContent />
    </Suspense>
  );
}
