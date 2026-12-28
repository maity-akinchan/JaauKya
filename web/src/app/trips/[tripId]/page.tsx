"use client";

import { TripRoom } from "@/components/TripRoom";
import { TripMapCard } from "@/components/TripMapCard";
import { EmergencyCard } from "@/components/EmergencyCard";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activePlan,
  buildTripReviewBrief,
  calculateCost,
  evaluateTaskStatus,
  formatMoney,
  getRegionByCode,
  type Feedback,
  type Trip,
  type Version,
} from "@jaaukya/shared";
import {
  ArrowLeft,
  Bus,
  CheckCircle2,
  Clock,
  Copy,
  Hotel,
  MessageCircle,
} from "lucide-react";
import { AuthGate } from "@/components/AuthGate";
import { ChatMediaPreview } from "@/components/ChatRichParts";
import { FamilyProposals } from "@/components/FamilyProposals";
import { ParentCompanionChat } from "@/components/ParentCompanionChat";
import { ParentReviewCards } from "@/components/ParentReviewCards";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import { GestureHint } from "@/components/ui/GestureHint";
import { SwipeActionRow } from "@/components/ui/SwipeActionRow";
import { useToast } from "@/components/ui/ToastProvider";
import type { AuthSession } from "@/lib/auth";
import {
  apiFetch,
  fetchProposalDetail,
  fetchTripUpdates,
  type TripQuickUpdate,
  fetchTripPlanForPreview,
  submitParentFeedback,
  type ProposalDetailResponse,
} from "@/lib/api";
import { ApiClientError, CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";


type ReviewSection = "overview" | "itinerary" | "checks" | "updates";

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
      key={`${session.sub}:${tripId}:${isPreviewMode}:${isSharedSnapshot}:${versionNum}`}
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
  const [savingCheck, setSavingCheck] = useState(false);
  const [checkNotice, setCheckNotice] = useState("");
  const [section, setSection] = useState<ReviewSection>("overview");
  const { toast } = useToast();
  const [saathiPrompt, setSaathiPrompt] = useState<string | null>(null);
  const saathiRef = useRef<HTMLElement | null>(null);
  const [records, setRecords] = useState<TripQuickUpdate[] | null>(null);
  const [updateError, setUpdateError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const addUpdate = useCallback((saved: TripQuickUpdate) => {
    setRecords(prev => [saved, ...(prev ?? []).filter(u => u.id !== saved.id)]);
    setUpdateError(false);
  }, []);
  const authorized = !!data && !data.version.revoked;
  useEffect(() => {
    if (!authorized) return;
    let closed = false;
    let loading = false;
    async function load() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const latest = await fetchTripUpdates(session, tripId);
        if (!closed) { setRecords(latest); setUpdateError(false); }
      } catch (error) {
        if (closed) return;
        setRecords(null);
        setUpdateError(true);
        if (error instanceof ApiClientError && [401,403,404].includes(error.statusCode)) {
          setData(null);
          setLoadError("Trip access unavailable. Return home to refresh.");
        }
      } finally { loading = false; }
    }
    void load();
    const timer = window.setInterval(load, 30000);
    document.addEventListener("visibilitychange", load);
    return () => { closed = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, [authorized, session, tripId, refresh]);

  // Voice & Q&A state
  const [draft, setDraft] = useState("");
  const [sendingDraft, setSendingDraft] = useState(false);
  const [reviewMode, setReviewMode] = useState<"ask" | "feedback">("ask");
  const [question, setQuestion] = useState("");
  const [feedbackLog, setFeedbackLog] = useState<Feedback[]>([]);
  const [feedbackError, setFeedbackError] = useState("");
  const [sentBanner, setSentBanner] = useState("");

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setLoadError("");
    setSection("overview");
    setReviewMode("ask");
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

  async function handleSendFeedback(
    action: "Ask" | "Change" | "Looks good" | "Let’s talk",
    item: string,
    text: string
  ) {
    if (!session || !data || !canSendFeedback || sendingDraft) return false;
    setSendingDraft(true);
    setSentBanner("");
    setFeedbackError("");
    try {
      const saved = await submitParentFeedback(session, tripId, data.version.number, {
        action,
        item,
        text,
      });
      setFeedbackLog((prev) => [...prev, saved]);
      setSentBanner(action === "Looks good" ? `Approval recorded for v${data.version.number}.` : "Your message was sent to the organiser.");
      return true;
    } catch (err) {
      setFeedbackError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.feedbackFailed));
      return false;
    } finally {
      setSendingDraft(false);
    }
  }

  const brief = useMemo(
    () =>
      data
        ? buildTripReviewBrief(data.version.trip, {
            includeCosts: Boolean(data.version.costs),
            diffSincePrevious: data.diffSincePrevious,
          })
        : null,
    [data]
  );

  const askSaathiAbout = useCallback((prompt: string) => {
    setReviewMode("ask");
    setSaathiPrompt(prompt);
    saathiRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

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

  if (!data || !brief) {
    return (
      <main id="main-content" className="mx-auto flex min-h-dvh max-w-lg items-center justify-center p-6 text-sm text-[#6B7280]">
        Loading trip plan…
      </main>
    );
  }

  const { version, previousVersionNumber, diffSincePrevious } = data;
  const updates = (records ?? []).filter(u => u.kind !== "live_location" && !u.mediaId).slice(0,20);
  const trip = version.trip;
  const plan = activePlan(trip);
  const cost = version.costs ? calculateCost(trip) : null;
  const answeredCount = brief.answeredCount;
  const region = trip.regionCode ? getRegionByCode(trip.regionCode) : undefined;
  async function saveCheck(form: HTMLFormElement, taskId?: string) {
    const text = String(new FormData(form).get("text") ?? "").trim();
    if (!text || savingCheck || !isPreviewMode) return;
    setSavingCheck(true);
    setCheckNotice("");
    try {
      const base = "/v1/trips/" + encodeURIComponent(tripId);
      const response = await apiFetch(session, taskId ? base + "/tasks/" + encodeURIComponent(taskId) + "/answers" : base, {
        method: taskId ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: trip.revision, ...(taskId ? { text } : {
          trip: { ...trip, tasks: [...trip.tasks, { id: crypto.randomUUID(), item: "Plan", question: text }] },
        }) }),
      });
      const saved = await response.json();
      setData(wrapTripAsPreviewVersion(saved.trip));
      form.reset();
      setCheckNotice(taskId ? "Answer saved" : "Check added");
    } catch (error) {
      setCheckNotice(toConsumerErrorMessage(error, "Couldn’t save. Try again."));
    } finally { setSavingCheck(false); }
  }

  function checkForm(taskId?: string) {
    if (!isPreviewMode) return null;
    const label = taskId ? "Record an answer" : "New check";
    return <form className="mt-2 flex gap-2" onSubmit={e => { e.preventDefault(); void saveCheck(e.currentTarget, taskId); }}>
      <input required name="text" disabled={savingCheck} maxLength={taskId ? 600 : 240} aria-label={label} placeholder={label}
        className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-white px-3 text-sm" />
      <button disabled={savingCheck} className="min-h-11 rounded-full bg-[#141923] px-4 text-sm font-bold text-white">{taskId ? "Save" : "Add"}</button>
    </form>;
  }
  const canSendFeedback = !isPreviewMode && !isSharedSnapshot && !version.revoked && version.recipientSub === session.sub;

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

        <div className="mt-4">
          <TripMapCard
            updates={records ?? []}
            onUpdate={addUpdate}
            session={session}
            trip={trip}
            canEdit={isPreviewMode}
            onSaveTrip={
              isPreviewMode
                ? async (updated) => {
                    const res = await apiFetch(session, `/v1/trips/${encodeURIComponent(tripId)}`, {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ expectedRevision: trip.revision, trip: updated }),
                    });
                    const payload = await res.json();
                    if (payload.trip) setData(wrapTripAsPreviewVersion(payload.trip));
                  }
                : undefined
            }
          />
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

        {isPreviewMode && <EmergencyCard key={"safety-" + session.sub + tripId} trip={trip} />}

        {isPreviewMode && <TripRoom key={session.sub + tripId} session={session} id={tripId} regionCode={trip.regionCode} />}

        {/* Clean Segmented Navigation (replaces 6-step Prev/Next stepper) */}
        <div
          role="tablist"
          aria-label="Trip plan sections"
          className="mt-5 grid grid-cols-4 gap-1 rounded-full bg-white p-1 shadow-xs"
        >
          {(
            [
              { id: "overview" as const, label: "Summary" },
              { id: "itinerary" as const, label: `Plan (${plan.itinerary.length})` },
              { id: "checks" as const, label: version.costs ? "Budget & Checks" : "Checks" },
              { id: "updates" as const, label: "Check-ins" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={section === tab.id}
              onClick={() => setSection(tab.id)}
              className={`truncate rounded-full px-2 py-2 text-[11px] font-extrabold transition ${
                section === tab.id
                  ? "bg-[#141923] text-white"
                  : "text-[#6B7280] hover:text-[#141923]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Active Section */}
        <div className="mt-4">
          {section === "overview" && (
            <ParentReviewCards
              trip={trip}
              version={version}
              brief={brief}
              previousVersionNumber={previousVersionNumber}
              diffSincePrevious={diffSincePrevious}
              onAskSaathi={askSaathiAbout}
            />
          )}

          {section === "itinerary" && (
            <div className="space-y-3 rounded-[26px] bg-white p-5 shadow-xs">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[#EE7A44]">
                Itinerary &amp; backup
              </p>
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3 py-1.5">
                  <Hotel className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />{" "}
                  {plan.stay || plan.itinerary.find((stop) => stop.category === "stay")?.title || "Stay undecided"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF4F4] px-3 py-1.5">
                  <Bus className="h-3.5 w-3.5 text-[#141923]" aria-hidden="true" />{" "}
                  {[plan.bus, plan.departure].filter(Boolean).join(" · ") || "Return undecided"}
                </span>
              </div>
              {plan.itinerary.length === 0 ? (
                <p className="text-sm text-[#6B7280]">No day-by-day stops added yet.</p>
              ) : (
                <ul className="space-y-2.5 pt-1 text-sm">
                  {plan.itinerary.map((stop, idx) => (
                    <li key={idx} className="flex items-center gap-3 rounded-2xl bg-[#FAF8F5] px-3.5 py-2.5">
                      <span className="w-20 shrink-0 text-xs font-bold text-[#6B7280]">
                        Day {stop.day} · {stop.time}
                      </span>
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#EE7A44]" />
                      <a
                        className="min-w-0 flex-1 break-words font-semibold text-[#145653] underline decoration-dotted underline-offset-4"
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${stop.title} in Maps`}
                        href={
                          "https://www.google.com/maps/search/?api=1&query=" +
                          encodeURIComponent(
                            stop.latitude != null && stop.longitude != null
                              ? [stop.latitude, stop.longitude].join(",")
                              : [stop.title, trip.destination].join(", ")
                          )
                        }
                      >
                        {stop.title}
                      </a>
                      {version.costs && stop.cost != null && stop.cost > 0 && (
                        <span className="shrink-0 text-xs font-bold text-[#6B7280]">
                          {formatMoney(stop.cost)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {(plan.backup || plan.backupStay || plan.backupRoute) && (
                <div className="space-y-1 rounded-2xl bg-[#EAF6F0] p-3.5 text-xs font-semibold text-[#141923]">
                  <p className="font-extrabold text-[#1D7A56]">Prepared Plan B</p>
                  {plan.backup && <p>Indoor backup: {plan.backup}</p>}
                  {plan.backupStay && <p>Backup stay: {plan.backupStay}</p>}
                  {plan.backupRoute && <p>Backup route: {plan.backupRoute}</p>}
                </div>
              )}
            </div>
          )}

          {section === "checks" && (
            <div className="space-y-4">
              {cost && (
                <div className="space-y-3 rounded-[26px] bg-white p-5 shadow-xs">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs font-extrabold uppercase tracking-wide text-[#EE7A44]">
                      Quoted expenses
                    </p>
                    <p className="text-xl font-extrabold text-[#141923]">
                      {cost.shares[0] ? `${formatMoney(cost.shares[0])} each` : "Quotes pending"}
                    </p>
                  </div>
                  <div className="divide-y divide-[#F3F4F6] text-sm">
                    {plan.itinerary
                      .filter((stop) => stop.cost != null && stop.cost > 0)
                      .map((stop, i) => (
                        <div key={`stop-${i}`} className="flex items-center justify-between py-2.5">
                          <div>
                            <p className="font-bold text-[#141923]">{stop.title}</p>
                            <p className="text-xs text-[#6B7280]">Stop · Day {stop.day} · whole group</p>
                          </div>
                          <span className="font-bold text-[#141923]">{formatMoney(stop.cost as number)}</span>
                        </div>
                      ))}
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

              <div className="space-y-3 rounded-[26px] bg-white p-5 shadow-xs">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[#EE7A44]">
                  {isPreviewMode ? "Group checklist" : "Checks at v" + version.number} ({answeredCount} of {trip.tasks.length} answered)
                </p>
                {checkForm()}
                {checkNotice && <p role="status" className="text-sm">{checkNotice}</p>}
                {!trip.tasks.length && !isPreviewMode && (
                  <p className="text-sm text-[#6B7280]">No checks shared in this version.</p>
                )}
                {trip.tasks.length > 0 && (
                  <GestureHint
                    storageKey="trip_checklist_swipe_hint"
                    text="Swipe right on any question to copy it for WhatsApp or a hotel call"
                  />
                )}
                {trip.tasks.map((task, idx) => {
                  const st = evaluateTaskStatus(trip, task);
                  const ans = task.answers[task.answers.length - 1];
                  return (
                    <SwipeActionRow
                      key={task.id}
                      peekHintKey={idx === 0 ? "trip_checklist_swipe_peek" : undefined}
                      className="rounded-2xl"
                      leftAction={{
                        label: "Copy",
                        icon: <Copy size={14} />,
                        tone: "coral",
                        onTrigger: () => {
                          const text = ans && st !== "Check again"
                            ? `${task.question} — ${ans.text}`
                            : task.question;
                          void navigator.clipboard?.writeText(text).then(() => {
                            toast({ message: "Checklist item copied!", tone: "success" });
                          });
                        },
                      }}
                    >
                    <div className="rounded-2xl bg-[#FAF8F5] p-3.5">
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
                      {checkForm(task.id)}
                      {ans && st !== "Check again" && (
                        <p className="mt-1.5 text-xs text-[#6B7280]">
                          {ans.text} · <strong className="text-[#141923]">{ans.owner}</strong> ({ans.date})
                        </p>
                      )}
                    </div>
                    </SwipeActionRow>
                  );
                })}
              </div>
            </div>
          )}

          {section === "updates" && (
            <div className="space-y-3 rounded-[26px] bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[#EE7A44]">
                  Recent check-ins
                </p>
                {!version.revoked && (
                  <button
                    type="button"
                    className="rounded-full bg-[#FAF8F5] px-3.5 py-1.5 text-xs font-bold text-[#141923]"
                    onClick={() => setRefresh((n) => n + 1)}
                  >
                    Refresh
                  </button>
                )}
              </div>
              {version.revoked ? (
                <p className="text-sm text-[#6B7280]">Sharing ended for this version.</p>
              ) : updateError ? (
                <p role="alert" className="text-sm text-[#B85C14]">Couldn’t refresh check-ins. Try again.</p>
              ) : !records ? (
                <p role="status" className="text-sm text-[#6B7280]">Loading check-ins…</p>
              ) : updates.length === 0 ? (
                <p className="text-sm text-[#6B7280]">No travel check-ins posted yet.</p>
              ) : (
                updates.map((u) => (
                  <div key={u.id} className="rounded-2xl bg-[#EAF4F4] p-3.5 text-sm">
                    {isPreviewMode && <p className="font-bold text-[#141923]">{u.authorName}</p>}
                    <p className="mt-0.5 text-[#141923]">{u.message}</p>
                    {u.mediaId && (
                      <ChatMediaPreview
                        session={session}
                        mediaId={u.mediaId}
                        mediaType={u.mediaType ?? "image"}
                        viewOnce={u.viewOnce}
                        alreadyViewed={u.viewedBy?.includes(session.sub)}
                        isMine={u.authorSub === session.sub}
                      />
                    )}
                    <p className="mt-1 inline-flex items-center gap-1 text-xs text-[#6B7280]">
                      <Clock className="h-3 w-3" aria-hidden="true" /> {new Date(u.createdAt).toLocaleString()}
                    </p>
                    {u.nextUpdateAtIso && (
                      <p className="text-xs text-[#485565]">
                        Planned check-in · {new Date(u.nextUpdateAtIso).toLocaleString()}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Quick Parent Decision Strip (for active reviewers) */}
        {canSendFeedback && (
          <div className="mt-4 rounded-[24px] bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={sendingDraft || feedbackLog.some((fb) => fb.action === "Looks good")}
                onClick={() =>
                  void handleSendFeedback(
                    "Looks good",
                    "Plan",
                    "I’m comfortable with this plan."
                  )
                }
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#EAF6F0] px-4 py-2.5 text-xs font-extrabold text-[#1D7A56] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {feedbackLog.some((fb) => fb.action === "Looks good")
                  ? `Approved v${version.number}`
                  : `Approve v${version.number}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewMode("feedback");
                  saathiRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#FCE0CE] px-4 py-2.5 text-xs font-extrabold text-[#B85C14]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                Request change
              </button>
            </div>
            {sentBanner && (
              <p role="status" className="mt-2 text-center text-xs font-bold text-[#1D7A56]">
                {sentBanner}
              </p>
            )}
            {feedbackError && (
              <p role="alert" className="mt-2 text-center text-xs font-bold text-[#B85C14]">
                {feedbackError}
              </p>
            )}
          </div>
        )}

        <section ref={saathiRef} className="mt-5 rounded-[28px] bg-white p-5 shadow-xs">
          {canSendFeedback && (
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-[#FAF8F5] p-1" aria-label="Review options">
              {(["ask", "feedback"] as const).map(mode => (
                <button key={mode} type="button" aria-pressed={reviewMode === mode}
                  className={`rounded-xl px-3 py-2.5 text-sm font-bold ${reviewMode === mode ? "bg-white text-[#141923] shadow-sm" : "text-[#59616B]"}`}
                  onClick={() => setReviewMode(mode)}>
                  {mode === "ask" ? "Ask Safar Saathi" : "Give feedback"}
                </button>
              ))}
            </div>
          )}
          {!version.revoked && (
            <div hidden={canSendFeedback && reviewMode !== "ask"}>
            <ParentCompanionChat
              key={`${tripId}:${version.number}`}
              active={!canSendFeedback || reviewMode === "ask"}
              session={session}
              tripId={tripId}
              tripTitle={trip.title}
              versionNumber={isPreviewMode ? undefined : version.number}
              planText={[trip.title, trip.destination, trip.dates, plan.stay, plan.bus, plan.departure, version.note].filter(Boolean).join(". ")}
              quickPrompts={brief.quickPrompts}
              externalQuestion={saathiPrompt}
              onExternalQuestionHandled={() => setSaathiPrompt(null)}
              onQuestion={setQuestion}
              onFeedback={canSendFeedback ? handleSendFeedback : undefined}
              sending={sendingDraft}
            />
            </div>
          )}
          {canSendFeedback && reviewMode === "feedback" && (
            <>
              <div className="mt-4 rounded-2xl bg-[#FAF8F5] p-4">
                <label htmlFor="parent-suggestion" className="font-bold">What should change?</label>
                {question.trim() && <button type="button" disabled={sendingDraft} className="ml-3 text-xs font-bold underline"
                  onClick={() => setDraft(question.trim().slice(0, 500))}>Use my last question</button>}
                <textarea id="parent-suggestion" placeholder="Could you return before 6 pm?" className="my-3 w-full rounded-xl border bg-white p-3 text-sm" rows={3}
                  aria-label="Private suggestions" disabled={sendingDraft} maxLength={500}
                  value={draft} onChange={e=>setDraft(e.target.value)} />
                <button type="button" disabled={sendingDraft || !draft.trim()}
                  className="rounded-full bg-[#141923] px-4 py-2 text-sm text-white disabled:opacity-50"
                  onClick={async()=>{
                    if (await handleSendFeedback("Change","Plan",draft.trim())) setDraft("");
                  }}>Send to organiser</button>
              </div>
              <div className="mt-4 flex gap-2 border-t border-[#F3F4F6] pt-4">
                <button
                  type="button"
                  disabled={sendingDraft || feedbackLog.some(fb => fb.action === "Looks good")}
                  onClick={() =>
                    handleSendFeedback(
                      "Looks good",
                      "Plan",
                      "I’m comfortable with this plan."
                    )
                  }
                  className="flex-1 rounded-full bg-[#EAF6F0] py-2.5 text-xs font-extrabold text-[#1D7A56]"
                >
                  {feedbackLog.some(fb => fb.action === "Looks good") ? "Approved" : "Approve"} v{version.number}
                </button>
                <button
                  type="button"
                  disabled={sendingDraft}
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
                <details className="mt-4 border-t border-[#F3F4F6] pt-3">
                  <summary className="cursor-pointer text-sm font-bold">Sent feedback ({feedbackLog.length})</summary>
                  <ul className="mt-2 space-y-2">
                    {feedbackLog.map((fb, idx) => (
                      <li key={fb.id ?? idx} className="rounded-xl bg-[#FAF8F5] p-2.5 text-xs">
                        <strong>{fb.action}</strong> · {fb.text}
                      </li>
                    ))}
                  </ul>
                </details>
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
