"use client";

import Link from "next/link";
import { plannerCount } from "@/lib/api";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  COMMUNITY_POST_TYPES,
  createTripFromRegionTemplate,
  getRegionBySlug,
  PREDEFINED_TRIP_TEMPLATES,
  SPOT_CATEGORIES,
  type CommunityComment,
  type CommunityPostType,
  type CommunityThread,
  type Spot,
  type SpotCategory,
  type UpcomingEventsResponse,
  type UserProfile,
} from "@jaaukya/shared";
import {
  ArrowLeft,
  Calendar,
  Camera,
  Compass,
  Copy,
  Flag,
  Heart,
  MapPin,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Star,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { DropZone } from "@/components/ui/DropZone";
import { GestureHint } from "@/components/ui/GestureHint";
import { useToast } from "@/components/ui/ToastProvider";
import { Tooltip } from "@/components/ui/Tooltip";
import type { AuthSession } from "@/lib/auth";
import {
  createComment,
  createSpot,
  createThread,
  createTripFromRegion,
  fetchRegionSpots,
  fetchRegionThreads,
  fetchThreadComments,
  fetchUpcomingEvents,
  rateSpot,
  submitContentReport,
  toggleSpotHighlight,
  uploadPhoto,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

const POST_TYPE_LABELS: Record<CommunityPostType, string> = {
  discussion: "Discussion",
  tip: "Local Tip",
  spot_highlight: "Spot Highlight",
};

function RegionDetailPageContent({
  session,
  profile,
  signOut,
}: {
  session: AuthSession;
  profile: UserProfile;
  signOut: () => void;
}) {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const slug = params.slug;
  const region = useMemo(() => getRegionBySlug(slug), [slug]);

  const [count,setCount] = useState<{code:string;value:number}|null>(null);
  useEffect(()=>{
    let current = true;
    if (region) void plannerCount(session,region.code).then(value=>{
      if (current && value) setCount({code:region.code,value});
    }).catch(()=>{ /* Optional statistic. */ });
    return ()=>{current=false;};
  },[region,session]);

  // Spots state
  const [selectedCategory, setSelectedCategory] = useState<SpotCategory | "all">("all");
  const [spots, setSpots] = useState<Spot[]>([]);
  const [loadingSpots, setLoadingSpots] = useState(true);
  const [discovering, setDiscovering] = useState(false);
  const [spotsError, setSpotsError] = useState("");
  const [showAddSpot, setShowAddSpot] = useState(false);
  const [spotName, setSpotName] = useState("");
  const [spotCategory, setSpotCategory] = useState<SpotCategory>("cafe");
  const [spotCity, setSpotCity] = useState("");
  const [spotAddress, setSpotAddress] = useState("");
  const [spotSummary, setSpotSummary] = useState("");
  const [spotPhotoPreview, setSpotPhotoPreview] = useState("");
  const [spotMediaId, setSpotMediaId] = useState<string | undefined>(undefined);
  const [uploadingSpotPhoto, setUploadingSpotPhoto] = useState(false);
  const [savingSpot, setSavingSpot] = useState(false);
  const [spotFormError, setSpotFormError] = useState("");

  // Community Threads state
  const [threads, setThreads] = useState<CommunityThread[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [threadsError, setThreadsError] = useState("");
  const [showNewThread, setShowNewThread] = useState(false);
  const [threadTitle, setThreadTitle] = useState("");
  const [threadBody, setThreadBody] = useState("");
  const [threadType, setThreadType] = useState<CommunityPostType>("discussion");
  const [threadSpotName, setThreadSpotName] = useState("");
  const [threadPhotoPreview, setThreadPhotoPreview] = useState("");
  const [threadMediaId, setThreadMediaId] = useState<string | undefined>(undefined);
  const [uploadingThreadPhoto, setUploadingThreadPhoto] = useState(false);
  const [postingThread, setPostingThread] = useState(false);
  const [threadFormError, setThreadFormError] = useState("");

  // Comments per thread
  const [openThreadId, setOpenThreadId] = useState<string | null>(null);
  const [commentsByThread, setCommentsByThread] = useState<Record<string, CommunityComment[]>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentErrors, setCommentErrors] = useState<Record<string, string>>({});
  const [reportNotice, setReportNotice] = useState("");

  // Events & Plan state
  const [eventsData, setEventsData] = useState<UpcomingEventsResponse | null>(null);
  const [usingPlan, setUsingPlan] = useState(false);
  const [planError, setPlanError] = useState("");

  async function handleReport(targetType: "spot" | "thread", targetId: string) {
    if (!region) return;
    setReportNotice("");
    try {
      await submitContentReport(session, {
        targetType,
        targetId,
        regionCode: region.code,
        reason: "Flagged by community member for admin review",
      });
      setReportNotice("Thank you — this item has been queued for admin moderation review.");
    } catch (err) {
      setThreadsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  useEffect(() => {
    if (!session || !region) return;
    let cancelled = false;

    setLoadingSpots(true);
    setSpotsError("");
    fetchRegionSpots(session, region.code, { category: selectedCategory })
      .then((res) => {
        if (!cancelled) setSpots(res);
      })
      .catch((err) => {
        if (!cancelled) setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      })
      .finally(() => {
        if (!cancelled) setLoadingSpots(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session, region, selectedCategory]);

  useEffect(() => {
    if (!session || !region) return;
    let cancelled = false;

    setLoadingThreads(true);
    setThreadsError("");
    fetchRegionThreads(session, region.code)
      .then((res) => {
        if (!cancelled) setThreads(res);
      })
      .catch((err) => {
        if (!cancelled) setThreadsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
      })
      .finally(() => {
        if (!cancelled) setLoadingThreads(false);
      });

    fetchUpcomingEvents(session, { regionCode: region.code })
      .then((res) => {
        if (!cancelled) setEventsData(res);
      })
      .catch(() => {
        // Non-blocking events banner
      });

    return () => {
      cancelled = true;
    };
  }, [session, region]);

  const regionTemplates = useMemo(() => {
    if (!region) return [];
    const matching = PREDEFINED_TRIP_TEMPLATES.filter((t) => t.regionCode === region.code);
    if (matching.length > 0) return matching;
    const starter = createTripFromRegionTemplate(region.code);
    return [
      {
        templateId: starter.templateId ?? `tpl-${region.code.toLowerCase()}`,
        regionCode: region.code,
        tagline: region.tagline,
        trip: starter,
      },
    ];
  }, [region]);

  if (!region) {
    return (
      <AppShell session={session} profile={profile} onSignOut={signOut}>
        <div className="rounded-[28px] bg-white p-8 text-center shadow-xs">
          <h1 className="text-xl font-extrabold text-[#141923]">Region not found</h1>
          <p className="mt-2 text-sm text-[#6B7280]">
            Choose any of India’s 28 states or 8 union territories from the directory.
          </p>
          <Link
            href="/explore"
            className="mt-4 inline-block rounded-full bg-[#EE7A44] px-6 py-2.5 text-xs font-bold text-white"
          >
            Browse all 36 regions
          </Link>
        </div>
      </AppShell>
    );
  }

  const activeRegion = region;

  async function handleUsePlan() {
    if (!session) return;
    setUsingPlan(true);
    setPlanError("");
    try {
      const created = await createTripFromRegion(session, activeRegion.code, {
        origin: profile.homeCity || undefined,
      });
      router.push(`/trips/${encodeURIComponent(created.id)}?mode=preview`);
    } catch (err) {
      setPlanError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setUsingPlan(false);
    }
  }

  async function handleDiscoverNearby() {
    if (!session) return;
    setDiscovering(true);
    setSpotsError("");
    try {
      const found = await fetchRegionSpots(session, activeRegion.code, {
        category: selectedCategory,
        discover: true,
        query: activeRegion.capital,
      });
      setSpots(found);
    } catch (err) {
      setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    } finally {
      setDiscovering(false);
    }
  }

  async function uploadSpotFile(file: File | undefined) {
    if (!file || !session) return;
    setSpotFormError("");
    setUploadingSpotPhoto(true);
    try {
      const uploaded = await uploadPhoto(session, file, "spot", activeRegion.code);
      setSpotPhotoPreview(uploaded.previewUrl);
      setSpotMediaId(uploaded.mediaId);
      toast({ message: "Spot photo ready!", tone: "success" });
    } catch (err) {
      setSpotFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.uploadFailed));
    } finally {
      setUploadingSpotPhoto(false);
    }
  }

  async function handleSpotPhotoPick(e: React.ChangeEvent<HTMLInputElement>) {
    await uploadSpotFile(e.target.files?.[0]);
  }

  async function handleAddSpot(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !spotName.trim() || !spotCity.trim() || !spotSummary.trim()) return;
    setSavingSpot(true);
    setSpotFormError("");
    try {
      const created = await createSpot(session, {
        regionCode: activeRegion.code,
        name: spotName,
        category: spotCategory,
        city: spotCity,
        address: spotAddress,
        summary: spotSummary,
        mediaIds: spotMediaId ? [spotMediaId] : [],
      });
      setSpots((prev) => [created, ...prev]);
      setShowAddSpot(false);
      setSpotName("");
      setSpotCity("");
      setSpotAddress("");
      setSpotSummary("");
      setSpotPhotoPreview("");
      setSpotMediaId(undefined);
    } catch (err) {
      setSpotFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setSavingSpot(false);
    }
  }

  async function handleRateSpot(spot: Spot, rating: number) {
    if (!session) return;
    setSpotsError("");
    try {
      const updated = await rateSpot(session, spot.id, rating, undefined, spot);
      setSpots((prev) => prev.map((s) => (s.id === spot.id ? updated : s)));
    } catch (err) {
      setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  async function handleToggleHighlight(spot: Spot) {
    if (!session) return;
    setSpotsError("");
    try {
      const res = await toggleSpotHighlight(session, spot.id, spot);
      setSpots((prev) => prev.map((s) => (s.id === spot.id ? res.spot : s)));
    } catch (err) {
      setSpotsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    }
  }

  async function uploadThreadFile(file: File | undefined) {
    if (!file || !session) return;
    setThreadFormError("");
    setUploadingThreadPhoto(true);
    try {
      const uploaded = await uploadPhoto(session, file, "thread", activeRegion.code);
      setThreadPhotoPreview(uploaded.previewUrl);
      setThreadMediaId(uploaded.mediaId);
      toast({ message: "Thread photo ready!", tone: "success" });
    } catch (err) {
      setThreadFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.uploadFailed));
    } finally {
      setUploadingThreadPhoto(false);
    }
  }

  async function handleThreadPhotoPick(e: React.ChangeEvent<HTMLInputElement>) {
    await uploadThreadFile(e.target.files?.[0]);
  }

  async function handleCreateThread(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !threadTitle.trim() || !threadBody.trim()) return;
    setPostingThread(true);
    setThreadFormError("");
    try {
      const created = await createThread(session, {
        regionCode: activeRegion.code,
        title: threadTitle,
        body: threadBody,
        postType: threadType,
        spotName: threadSpotName.trim() || undefined,
        mediaIds: threadMediaId ? [threadMediaId] : [],
      });
      setThreads((prev) => [created, ...prev]);
      setShowNewThread(false);
      setThreadTitle("");
      setThreadBody("");
      setThreadSpotName("");
      setThreadPhotoPreview("");
      setThreadMediaId(undefined);
    } catch (err) {
      setThreadFormError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setPostingThread(false);
    }
  }

  async function handleToggleComments(threadId: string) {
    if (openThreadId === threadId) {
      setOpenThreadId(null);
      return;
    }
    setOpenThreadId(threadId);
    if (!session || commentsByThread[threadId]) return;
    try {
      const { comments: list } = await fetchThreadComments(session, threadId);
      setCommentsByThread((prev) => ({ ...prev, [threadId]: list }));
    } catch (err) {
      setCommentErrors((prev) => ({
        ...prev,
        [threadId]: toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed),
      }));
    }
  }

  async function handlePostComment(e: React.FormEvent, threadId: string) {
    e.preventDefault();
    const draft = (commentDrafts[threadId] ?? "").trim();
    if (!session || !draft) return;
    setCommentErrors((prev) => ({ ...prev, [threadId]: "" }));
    try {
      const res = await createComment(session, threadId, draft);
      setCommentsByThread((prev) => ({
        ...prev,
        [threadId]: [...(prev[threadId] ?? []), res.comment],
      }));
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId ? { ...t, commentCount: t.commentCount + 1 } : t
        )
      );
      setCommentDrafts((prev) => ({ ...prev, [threadId]: "" }));
    } catch (err) {
      setCommentErrors((prev) => ({
        ...prev,
        [threadId]: toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed),
      }));
    }
  }

  return (
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      {reportNotice && (
        <div className="mb-4 rounded-2xl bg-[#EAF6F0] px-4 py-3 text-xs font-bold text-[#1D7A56]">
          {reportNotice}
        </div>
      )}
      <div className="mb-4">
        <Link
          href="/explore"
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          All 36 Regions
        </Link>
      </div>

      {/* Region Hero Card */}
      <section className="rounded-[32px] bg-white p-6 shadow-xs sm:p-7">
        <div className="flex flex-col items-center gap-6 sm:flex-row">
          <div className="w-40 shrink-0 sm:w-44">
            <RegionVectorArt region={activeRegion} variant="arch" decorative={false} />
          </div>
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
              <span className="rounded-full bg-[#EAF4F4] px-3 py-1 text-xs font-bold text-[#141923]">
                {activeRegion.type === "ut" ? "Union Territory" : "State"} · {activeRegion.macroZone}
              </span>
              <span className="rounded-full bg-[#FFF4EA] px-3 py-1 text-xs font-bold text-[#B85C14]">
                Best months: {activeRegion.bestMonths}
              </span>
            </div>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[#141923]">
              {activeRegion.name}
            </h1>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-sm font-semibold text-[#6B7280] sm:justify-start">
              <MapPin className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
              Capital: {activeRegion.capital}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[#6B7280]">{activeRegion.tagline}</p>
            {count?.code === activeRegion.code && <p className="mt-2 text-sm font-semibold text-[#1D7A56]">
              {count.value.toLocaleString("en-IN")}+ people have planned trips in this region
            </p>}

            <div className="mt-3 flex flex-wrap justify-center gap-1.5 sm:justify-start">
              {activeRegion.highlights.map((hl) => (
                <a key={hl} target="_blank" rel="noopener noreferrer"
                  href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([hl, activeRegion.name, "India"].join(", "))}
                  className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#141923] hover:underline">
                  <MapPin size={14} aria-hidden />{hl}
                </a>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Predefined Trip Plan(s) */}
      <section className="mt-6">
        <h2 className="mb-3 text-lg font-extrabold text-[#141923]">Predefined Trip Plans</h2>
        {planError && (
          <p role="alert" className="mb-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
            {planError}
          </p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {regionTemplates.map((tpl) => (
            <article key={tpl.templateId} className="rounded-[28px] bg-[#E6F3F6] p-5 shadow-xs">
              <p className="text-xs font-bold uppercase tracking-wide text-[#EE7A44]">
                Ready-to-customize itinerary
              </p>
              <h3 className="mt-1 text-lg font-extrabold text-[#141923]">{tpl.trip.title}</h3>
              <p className="mt-1 text-xs font-semibold text-[#6B7280]">
                {tpl.trip.destination} · {tpl.trip.dates}
              </p>
              <p className="mt-2 text-xs text-[#141923]">{tpl.tagline}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={usingPlan}
                  onClick={handleUsePlan}
                  className="rounded-full bg-[#EE7A44] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:opacity-95 disabled:opacity-50"
                >
                  {usingPlan ? "Opening plan…" : "Use this plan"}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Categorized Spots + Add / Rate / Highlight / Discover / Photos */}
      <section className="mt-8 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#141923]">Places & Categorized Spots</h2>
            <p className="text-xs text-[#6B7280]">
              Hotels, monuments, restaurants, cafes, nature spots, and local markets.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={discovering}
              onClick={handleDiscoverNearby}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#EAF4F4] px-4 py-2 text-xs font-bold text-[#141923] hover:bg-[#FCE0CE] disabled:opacity-50"
            >
              <Compass className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
              {discovering ? "Discovering…" : "Discover nearby"}
            </button>
            <button
              type="button"
              onClick={() => setShowAddSpot((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {showAddSpot ? "Close" : "Add a spot"}
            </button>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold ${
              selectedCategory === "all"
                ? "bg-[#141923] text-white"
                : "bg-[#F1F3F5] text-[#6B7280]"
            }`}
          >
            All
          </button>
          {SPOT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold capitalize ${
                selectedCategory === cat
                  ? "bg-[#141923] text-white"
                  : "bg-[#F1F3F5] text-[#6B7280]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {showAddSpot && (
          <DropZone
            onFiles={(files) => void uploadSpotFile(files[0])}
            title="Drop a spot photo here"
            subtitle="JPG, PNG, or WebP"
            disabled={savingSpot || uploadingSpotPhoto}
            className="mt-4 rounded-2xl"
          >
          <form onSubmit={handleAddSpot} className="space-y-3 rounded-2xl bg-[#FAF8F5] p-4">
            <h3 className="text-sm font-extrabold text-[#141923]">Share a spot in {activeRegion.name}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="spot-name" className="block text-xs font-bold text-[#6B7280]">
                  Spot name
                </label>
                <input
                  id="spot-name"
                  type="text"
                  required
                  value={spotName}
                  onChange={(e) => setSpotName(e.target.value)}
                  placeholder="e.g. Cafe 1947"
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="spot-category" className="block text-xs font-bold text-[#6B7280]">
                  Category
                </label>
                <select
                  id="spot-category"
                  value={spotCategory}
                  onChange={(e) => setSpotCategory(e.target.value as SpotCategory)}
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none"
                >
                  {SPOT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="spot-city" className="block text-xs font-bold text-[#6B7280]">
                  City / Town
                </label>
                <input
                  id="spot-city"
                  type="text"
                  required
                  value={spotCity}
                  onChange={(e) => setSpotCity(e.target.value)}
                  placeholder={activeRegion.capital}
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="spot-address" className="block text-xs font-bold text-[#6B7280]">
                  Area / Landmark (optional)
                </label>
                <input
                  id="spot-address"
                  type="text"
                  value={spotAddress}
                  onChange={(e) => setSpotAddress(e.target.value)}
                  placeholder="Near riverside bridge"
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="spot-summary" className="block text-xs font-bold text-[#6B7280]">
                What makes it great?
              </label>
              <textarea
                id="spot-summary"
                rows={2}
                required
                minLength={3}
                value={spotSummary}
                onChange={(e) => setSpotSummary(e.target.value)}
                placeholder="Share helpful details like seating, timings, or popular dishes."
                className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]">
                <Camera className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
                {uploadingSpotPhoto ? "Preparing photo…" : "Add photo (JPG/PNG/WebP)"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleSpotPhotoPick}
                  className="visually-hidden"
                />
              </label>
              {spotPhotoPreview && (
                <img
                  src={spotPhotoPreview}
                  alt="Selected spot preview"
                  className="h-14 w-14 rounded-2xl object-cover shadow-xs"
                />
              )}
            </div>

            {spotFormError && (
              <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-3.5 py-2 text-xs font-bold text-[#B85C14]">
                {spotFormError}
              </p>
            )}

            <button
              type="submit"
              disabled={savingSpot || uploadingSpotPhoto}
              className="rounded-full bg-[#141923] px-6 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {savingSpot ? "Saving spot…" : "Publish spot"}
            </button>
          </form>
          </DropZone>
        )}

        {spotsError && (
          <p role="alert" className="mt-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
            {spotsError}
          </p>
        )}

        {loadingSpots ? (
          <p className="mt-4 text-sm text-[#6B7280]">Loading spots…</p>
        ) : spots.length === 0 ? (
          <p className="mt-4 text-sm text-[#6B7280]">
            No spots in this category yet. Add one or click “Discover nearby”.
          </p>
        ) : (
          <>
          <div className="mt-3">
            <GestureHint
              storageKey="region_spot_context_hint"
              text="Right-click or hold any spot card to open Maps, copy details, or highlight"
            />
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {spots.map((spot) => {
              const mapsHref =
                "https://www.google.com/maps/search/?api=1&query=" +
                encodeURIComponent(
                  spot.coordinates
                    ? [spot.coordinates.lat, spot.coordinates.lng].join(",")
                    : [spot.name, spot.city, activeRegion.name, "India"].join(", ")
                );
              return (
              <ContextMenuTrigger
                key={spot.id}
                title={spot.name}
                items={[
                  {
                    id: "highlight",
                    label: spot.highlightedByUser ? "Remove highlight" : "Highlight this spot",
                    icon: <Heart size={14} className={spot.highlightedByUser ? "fill-[#EE7A44] text-[#EE7A44]" : ""} />,
                    onSelect: () => void handleToggleHighlight(spot),
                  },
                  {
                    id: "maps",
                    label: "Open in Google Maps",
                    icon: <MapPin size={14} />,
                    onSelect: () => window.open(mapsHref, "_blank", "noopener,noreferrer"),
                  },
                  {
                    id: "copy",
                    label: "Copy spot summary",
                    icon: <Copy size={14} />,
                    onSelect: () => {
                      void navigator.clipboard
                        ?.writeText(`${spot.name} (${spot.category} · ${spot.city}) — ${spot.summary}`)
                        .then(() => toast({ message: "Spot details copied!", tone: "success" }));
                    },
                  },
                  {
                    id: "report",
                    label: "Report for review",
                    icon: <Flag size={14} />,
                    danger: true,
                    onSelect: () => void handleReport("spot", spot.id),
                  },
                ]}
              >
              <article className="h-full min-w-0 rounded-2xl bg-[#FAF8F5] p-4 transition hover:shadow-xs">
                {spot.source === "curated" && spot.photoUrls[0] && (
                  <img src={spot.photoUrls[0]} alt={spot.name} loading="lazy"
                    className="mb-4 aspect-[16/9] w-full rounded-xl object-cover" />
                )}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#EE7A44]">
                      {spot.category}
                    </span>
                    <span className="rounded-full bg-[#EAF4F4] px-2.5 py-0.5 text-[10px] font-bold text-[#141923]">
                      {spot.isCuratedStarter
                        ? "Curated Highlight"
                        : spot.source === "amazon-location"
                          ? "Nearby Place"
                          : "Community"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleHighlight(spot)}
                    aria-pressed={Boolean(spot.highlightedByUser)}
                    aria-label={`Highlight ${spot.name}`}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                      spot.highlightedByUser
                        ? "bg-[#FCE0CE] text-[#B85C14]"
                        : "bg-white text-[#6B7280]"
                    }`}
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${spot.highlightedByUser ? "fill-[#EE7A44] text-[#EE7A44]" : ""}`}
                      aria-hidden="true"
                    />
                    {spot.highlightCount}
                  </button>
                </div>

                <h3 className="mt-2 text-base font-extrabold text-[#141923]">{spot.name}</h3>
                <a target="_blank" rel="noopener noreferrer"
                  href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(spot.coordinates
                    ? [spot.coordinates.lat, spot.coordinates.lng].join(",")
                    : [spot.name, spot.city, activeRegion.name, "India"].join(", "))}
                  className="inline-flex items-center gap-1 py-2 text-xs font-bold text-[#145653] hover:underline">
                  <MapPin size={14} aria-hidden />{spot.coordinates ? "View on map" : "Search Maps"}
                </a>
                <p className="text-xs font-semibold text-[#6B7280]">
                  {spot.city}
                  {spot.address ? ` · ${spot.address}` : ""}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">{spot.summary}</p>

                {spot.photoUrls.length > (spot.source === "curated" ? 1 : 0) && (
                  <div className="mt-3 flex gap-2 overflow-x-auto">
                    {spot.photoUrls.slice(spot.source === "curated" ? 1 : 0).map((url, idx) => (
                      <img
                        key={`${spot.id}-photo-${idx}`}
                        src={url}
                        alt={`${spot.name} photo ${idx + 1}`}
                        className="h-24 w-32 shrink-0 rounded-2xl object-cover"
                      />
                    ))}
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFECE6] pt-2.5">
                  <span className="text-xs font-bold text-[#141923]">
                    {spot.averageRating > 0
                      ? `${spot.averageRating.toFixed(1)} (${spot.ratingCount})`
                      : "Be first to rate"}
                  </span>
                  <div className="flex items-center gap-1" role="group" aria-label={`Rate ${spot.name}`}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Tooltip key={star} label={`Rate ${star} / 5`} side="top">
                        <button
                          type="button"
                          onClick={() => {
                            void handleRateSpot(spot, star);
                            toast({ message: `Rated ${spot.name} ${star}/5 ★`, tone: "success" });
                          }}
                          aria-label={`Rate ${star} out of 5`}
                          className="rounded-full p-1 transition hover:scale-110 hover:bg-[#FCE0CE]"
                        >
                          <Star
                            className={`h-4 w-4 ${
                              star <= Math.round(spot.averageRating)
                                ? "fill-[#F6C84C] text-[#F6C84C]"
                                : "text-[#D1D5DB]"
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </Tooltip>
                    ))}
                    <button
                      type="button"
                      onClick={() => void handleReport("spot", spot.id)}
                      className="ml-2 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#6B7280] hover:bg-[#FCE0CE] hover:text-[#B85C14]"
                    >
                      Report
                    </button>
                  </div>
                </div>
              </article>
              </ContextMenuTrigger>
              );
            })}
          </div>
          </>
        )}
      </section>

      {/* Regional Community Threads */}
      <section className="mt-8 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#141923]">
              <MessageSquare className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
              {activeRegion.name} Community Threads
            </h2>
            <p className="text-xs text-[#6B7280]">
              Curated starter tips and real traveler & parent discussions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewThread((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {showNewThread ? "Close" : "Start a thread"}
          </button>
        </div>

        {showNewThread && (
          <DropZone
            onFiles={(files) => void uploadThreadFile(files[0])}
            title="Drop a thread photo here"
            subtitle="JPG, PNG, or WebP"
            disabled={postingThread || uploadingThreadPhoto}
            className="mt-4 rounded-2xl"
          >
          <form onSubmit={handleCreateThread} className="space-y-3 rounded-2xl bg-[#FAF8F5] p-4">
            <h3 className="text-sm font-extrabold text-[#141923]">Post in {activeRegion.name}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="thread-title" className="block text-xs font-bold text-[#6B7280]">
                  Title
                </label>
                <input
                  id="thread-title"
                  type="text"
                  required
                  minLength={3}
                  value={threadTitle}
                  onChange={(e) => setThreadTitle(e.target.value)}
                  placeholder="e.g. Morning transit tip from Old Town"
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <div>
                <label htmlFor="thread-type" className="block text-xs font-bold text-[#6B7280]">
                  Post type
                </label>
                <select
                  id="thread-type"
                  value={threadType}
                  onChange={(e) => setThreadType(e.target.value as CommunityPostType)}
                  className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none"
                >
                  {COMMUNITY_POST_TYPES.map((pt) => (
                    <option key={pt} value={pt}>
                      {POST_TYPE_LABELS[pt]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="thread-spot" className="block text-xs font-bold text-[#6B7280]">
                Related spot (optional)
              </label>
              <input
                id="thread-spot"
                type="text"
                value={threadSpotName}
                onChange={(e) => setThreadSpotName(e.target.value)}
                placeholder="e.g. Mall Road Market"
                className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <div>
              <label htmlFor="thread-body" className="block text-xs font-bold text-[#6B7280]">
                Details
              </label>
              <textarea
                id="thread-body"
                rows={3}
                required
                minLength={3}
                value={threadBody}
                onChange={(e) => setThreadBody(e.target.value)}
                placeholder="Share helpful local notes. Avoid personal phone numbers or emails."
                className="mt-1 w-full rounded-2xl bg-white px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]">
                <Camera className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
                {uploadingThreadPhoto ? "Preparing photo…" : "Attach photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleThreadPhotoPick}
                  className="visually-hidden"
                />
              </label>
              {threadPhotoPreview && (
                <img
                  src={threadPhotoPreview}
                  alt="Thread photo preview"
                  className="h-14 w-14 rounded-2xl object-cover shadow-xs"
                />
              )}
            </div>

            {threadFormError && (
              <p role="alert" className="rounded-2xl bg-[#FCE0CE] px-3.5 py-2 text-xs font-bold text-[#B85C14]">
                {threadFormError}
              </p>
            )}

            <button
              type="submit"
              disabled={postingThread || uploadingThreadPhoto}
              className="rounded-full bg-[#EE7A44] px-6 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {postingThread ? "Posting…" : "Post to community"}
            </button>
          </form>
          </DropZone>
        )}

        {threadsError && (
          <p role="alert" className="mt-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
            {threadsError}
          </p>
        )}

        {loadingThreads ? (
          <p className="mt-4 text-sm text-[#6B7280]">Loading discussions…</p>
        ) : (
          <div className="mt-4 space-y-3">
            {threads.map((thread) => {
              const isStarter = thread.isCuratedStarter || thread.authorType === "curated_starter";
              const comments = commentsByThread[thread.id] ?? [];
              const isOpen = openThreadId === thread.id;
              return (
                <article key={thread.id} className="rounded-2xl bg-[#FAF8F5] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isStarter
                            ? "bg-[#FFF4EA] text-[#B85C14]"
                            : thread.authorType === "parent"
                              ? "bg-[#EAF4F4] text-[#141923]"
                              : "bg-[#EAF6F0] text-[#1D7A56]"
                        }`}
                      >
                        {isStarter
                          ? "Curated Starter"
                          : thread.authorType === "parent"
                            ? "Guardian"
                            : "Traveler"}
                      </span>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#6B7280]">
                        {POST_TYPE_LABELS[thread.postType]}
                      </span>
                      {thread.spotName && (
                        <span className="text-[11px] font-bold text-[#EE7A44]">
                          @ {thread.spotName}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-[#6B7280]">
                      {thread.authorName}
                    </span>
                  </div>

                  <h3 className="mt-2 text-base font-extrabold text-[#141923]">{thread.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-[#6B7280]">{thread.body}</p>

                  {thread.photoUrls.length > 0 && (
                    <div className="mt-3 flex gap-2 overflow-x-auto">
                      {thread.photoUrls.map((url, idx) => (
                        <img
                          key={`${thread.id}-img-${idx}`}
                          src={url}
                          alt={`${thread.title} photo ${idx + 1}`}
                          className="h-28 w-40 shrink-0 rounded-2xl object-cover"
                        />
                      ))}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => handleToggleComments(thread.id)}
                      aria-expanded={isOpen}
                      className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
                    >
                      {isOpen ? "Hide replies" : `Replies (${thread.commentCount})`}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="mt-3 space-y-2 border-t border-[#EFECE6] pt-3">
                      {comments.length === 0 ? (
                        <p className="text-xs text-[#6B7280]">No replies yet. Add the first helpful note.</p>
                      ) : (
                        comments.map((cmt) => (
                          <div key={cmt.id} className="rounded-xl bg-white p-3 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-extrabold text-[#141923]">{cmt.authorName}</span>
                              <span className="rounded-full bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-bold text-[#6B7280]">
                                {cmt.authorType === "parent" ? "Guardian" : "Traveler"}
                              </span>
                            </div>
                            <p className="mt-1 text-[#141923]">{cmt.body}</p>
                          </div>
                        ))
                      )}

                      {commentErrors[thread.id] && (
                        <p role="alert" className="rounded-xl bg-[#FCE0CE] px-3 py-2 text-xs font-bold text-[#B85C14]">
                          {commentErrors[thread.id]}
                        </p>
                      )}

                      <form onSubmit={(e) => handlePostComment(e, thread.id)} className="flex gap-2">
                        <label htmlFor={`reply-${thread.id}`} className="visually-hidden">
                          Write a reply
                        </label>
                        <input
                          id={`reply-${thread.id}`}
                          type="text"
                          required
                          value={commentDrafts[thread.id] ?? ""}
                          onChange={(e) =>
                            setCommentDrafts((prev) => ({ ...prev, [thread.id]: e.target.value }))
                          }
                          placeholder="Add a helpful reply…"
                          className="flex-1 rounded-full bg-white px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-[#EE7A44]"
                        />
                        <button
                          type="submit"
                          aria-label="Send reply"
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#141923] text-white"
                        >
                          <Send className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </form>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Regional Upcoming Events */}
      <section className="mt-8 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2">
          <Calendar className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-[#141923]">
            Upcoming Events in {activeRegion.name}
          </h2>
        </div>

        {eventsData ? (
          <div className="mt-3 space-y-3">
            <div className="rounded-2xl bg-[#EAF6F0] p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#1D7A56]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Seasonal Highlights
              </p>
              <p className="mt-1 text-sm font-semibold text-[#141923]">{eventsData.aiOverview}</p>
              {eventsData.notice && (
                <p className="mt-1 text-xs text-[#6B7280]">{eventsData.notice}</p>
              )}
            </div>
            {eventsData.events.length === 0 ? (
              <p className="text-xs text-[#6B7280]">No seasonal events listed for this region yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {eventsData.events.map((evt) => (
                  <article key={evt.id} className="rounded-2xl bg-[#FAF8F5] p-4">
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#EE7A44]">
                        {evt.category}
                      </span>
                      <span className="text-[11px] font-semibold text-[#6B7280]">{evt.dateLabel}</span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-extrabold text-[#141923]">{evt.title}</h3>
                    <p className="text-xs font-semibold text-[#6B7280]">{evt.venue}</p>
                    <p className="mt-1 text-xs text-[#6B7280]">{evt.summary}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="mt-2 text-xs text-[#6B7280]">Loading seasonal calendar…</p>
        )}
      </section>
    </AppShell>
  );
}

export default function RegionDetailPage() {
  return (
    <AuthGate>
      {({ session, profile, signOut }) => (
        <RegionDetailPageContent session={session} profile={profile} signOut={signOut} />
      )}
    </AuthGate>
  );
}
