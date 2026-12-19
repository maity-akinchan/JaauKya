"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  getRegionByCode,
  INDIA_REGIONS,
  PREDEFINED_TRIP_TEMPLATES,
  SEEDED_COMMUNITY_THREADS,
  type CircleConnection,
  type Trip,
  type UserProfile,
} from "@jaaukya/shared";
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Compass,
  MapPin,
  MessageSquare,
  Plus,
  Sparkles,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { OnboardingModal } from "@/components/OnboardingModal";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import { isGuestSession, loadSession, signInDemo, type AuthSession } from "@/lib/auth";
import {
  createCustomTrip,
  createTripFromRegion,
  fetchCircle,
  fetchInbox,
  fetchProfile,
  fetchTravelerTrips,
  type InboxProposal,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";
import { createDefaultProfile, loadLocalCircle, loadLocalProfile } from "@/lib/local-store";

const tripArt = (index: number) => `/trips/trip${index >= 0 && index <= 3 ? index : 0}.webp`;

export default function HomePage() {
  const router = useRouter();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [profile, setProfile] = useState<UserProfile>(() => createDefaultProfile());
  const [onboardingOpen, setOnboardingOpen] = useState(false);

  const [proposals, setProposals] = useState<InboxProposal[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [circle, setCircle] = useState<CircleConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Quick custom trip drawer
  const [showNewTrip, setShowNewTrip] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newOrigin, setNewOrigin] = useState("");
  const [newDestination, setNewDestination] = useState("");
  const [newDates, setNewDates] = useState("");
  const [newRegionCode, setNewRegionCode] = useState("IN-HP");
  const [creatingTrip, setCreatingTrip] = useState(false);

  useEffect(() => {
    const activeSession = loadSession() ?? signInDemo("Guest", "traveler");
    const localProfile = loadLocalProfile();
    setSession(activeSession);
    setProfile(localProfile);
    setCircle(loadLocalCircle());
    if (!localProfile.onboardingCompleted) {
      setOnboardingOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setLoading(true);
    setError("");

    async function loadDashboard(active: AuthSession) {
      try {
        const resolvedProfile = !isGuestSession(active)
          ? await fetchProfile(active)
          : loadLocalProfile();
        if (cancelled) return;
        setProfile(resolvedProfile);

        const [inboxData, travelerTrips, circleData] = await Promise.all([
          fetchInbox(active),
          fetchTravelerTrips(active),
          fetchCircle(active),
        ]);
        if (cancelled) return;
        setProposals(inboxData);
        setTrips(travelerTrips);
        setCircle(circleData);
      } catch (err) {
        if (!cancelled) {
          setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadDashboard(session);
    return () => {
      cancelled = true;
    };
  }, [session]);

  async function handleUseTemplate(regionCode: string) {
    if (!session) return;
    setError("");
    setCreatingTrip(true);
    try {
      const created = await createTripFromRegion(session, regionCode, {
        origin: profile.homeCity || undefined,
      });
      setTrips((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      router.push(`/trips/${encodeURIComponent(created.id)}?mode=preview`);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setCreatingTrip(false);
    }
  }

  async function handleCreateCustomTrip(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !newTitle.trim() || !newDestination.trim()) return;
    setError("");
    setCreatingTrip(true);
    try {
      const created = await createCustomTrip(session, {
        title: newTitle,
        origin: newOrigin || profile.homeCity || "Home City",
        destination: newDestination,
        dates: newDates || "Flexible dates",
        regionCode: newRegionCode,
      });
      setTrips((prev) => [created, ...prev]);
      setShowNewTrip(false);
      setNewTitle("");
      setNewDestination("");
      setNewDates("");
      router.push(`/trips/${encodeURIComponent(created.id)}?mode=preview`);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      setCreatingTrip(false);
    }
  }

  const featuredRegions = INDIA_REGIONS.slice(0, 6);
  const spotlightThreads = SEEDED_COMMUNITY_THREADS.slice(0, 3);
  const isParent = profile.role === "parent";

  return (
    <AppShell
      session={session}
      profile={profile}
      onOpenOnboarding={() => setOnboardingOpen(true)}
    >
      <OnboardingModal
        open={onboardingOpen}
        initialProfile={profile}
        onClose={() => setOnboardingOpen(false)}
        onComplete={({ session: nextSession, profile: nextProfile }) => {
          setSession(nextSession);
          setProfile(nextProfile);
          setOnboardingOpen(false);
        }}
      />

      {/* Consumer Hero Banner */}
      <section className="rounded-[32px] bg-[#EAF4F4] p-6 shadow-xs sm:p-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#EE7A44]">
              {isParent ? "Family Review & India Explorer" : "Travel Planner & Regional Community"}
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#141923] sm:text-3xl">
              Hi, {profile.displayName || "Traveler"}
            </h1>
            <p className="mt-1.5 max-w-xl text-sm text-[#6B7280]">
              {isParent
                ? "Review shared family trip plans, ask questions in your language, and explore spots across all 36 states & union territories."
                : "Plan trips with friends, keep family in the loop, and discover curated spots & community tips across all 36 regions of India."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/explore"
              className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white transition hover:opacity-90"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Explore 36 regions
            </Link>
            <Link
              href="/profile"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2.5 text-xs font-bold text-[#141923] shadow-xs hover:bg-[#FCE0CE]"
            >
              <Users className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
              Circle ({circle.length})
            </Link>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-2xl bg-[#FCE0CE] px-4 py-3 text-sm font-bold text-[#B85C14]"
        >
          {error}
        </div>
      )}

      {/* Role-aware primary section */}
      {isParent ? (
        <section className="mt-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-[#141923]">Shared with you</h2>
            <span className="rounded-full bg-[#141923] px-3 py-1 text-xs font-bold text-white">
              {proposals.length} active
            </span>
          </div>

          {loading ? (
            <div className="rounded-[28px] bg-white p-8 text-center text-sm text-[#6B7280]">
              Loading shared plans…
            </div>
          ) : proposals.length === 0 ? (
            <div className="rounded-[28px] bg-white p-7 text-center shadow-xs">
              <p className="text-sm font-bold text-[#141923]">No shared trip proposals yet</p>
              <p className="mt-1 text-xs text-[#6B7280]">
                When someone in your Family & Friends circle shares a trip proposal, it will appear here.
              </p>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              {proposals.map((p) => (
                <article
                  key={`${p.tripId}-${p.latestVersion}`}
                  className="rounded-[32px] bg-[#E6F3F6] p-5 shadow-xs"
                >
                  <div className="relative mx-auto mb-4 h-44 w-44 overflow-hidden rounded-full border-4 border-white shadow-sm">
                    <img
                      src={tripArt(p.art)}
                      alt={p.destination}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="mb-3 flex items-center justify-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#141923]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
                      v{p.latestVersion}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#6B7280]">
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />
                      {p.travelerCount} going
                    </span>
                  </div>
                  <div className="text-center">
                    <h3 className="text-xl font-extrabold text-[#141923]">{p.title}</h3>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-[#6B7280]">
                      <MapPin className="h-3.5 w-3.5 text-[#EE7A44]" aria-hidden="true" />
                      {p.origin} → {p.destination}
                    </p>
                    <p className="mt-1 flex items-center justify-center gap-1.5 text-xs font-semibold text-[#141923]">
                      <Calendar className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
                      {p.dates} · {p.openQuestions} open checks
                    </p>
                  </div>
                  <div className="mt-5 flex justify-center">
                    <Link
                      href={`/trips/${encodeURIComponent(p.tripId)}?v=${p.latestVersion}`}
                      className="rounded-full bg-[#EE7A44] px-8 py-3 text-sm font-bold text-white shadow-xs transition hover:opacity-95"
                    >
                      Show details
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="mt-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-[#141923]">My Trips</h2>
            <button
              type="button"
              onClick={() => setShowNewTrip((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-95"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {showNewTrip ? "Close form" : "New custom trip"}
            </button>
          </div>

          {showNewTrip && (
            <form
              onSubmit={handleCreateCustomTrip}
              className="mb-5 space-y-3 rounded-[28px] bg-white p-5 shadow-xs"
            >
              <h3 className="text-sm font-extrabold text-[#141923]">Plan a custom trip</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="trip-title" className="block text-xs font-bold text-[#6B7280]">
                    Trip title
                  </label>
                  <input
                    id="trip-title"
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g. Coorg Coffee Trail"
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                </div>
                <div>
                  <label htmlFor="trip-region" className="block text-xs font-bold text-[#6B7280]">
                    State / UT
                  </label>
                  <select
                    id="trip-region"
                    value={newRegionCode}
                    onChange={(e) => setNewRegionCode(e.target.value)}
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  >
                    {INDIA_REGIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="trip-origin" className="block text-xs font-bold text-[#6B7280]">
                    Starting from
                  </label>
                  <input
                    id="trip-origin"
                    type="text"
                    value={newOrigin}
                    onChange={(e) => setNewOrigin(e.target.value)}
                    placeholder={profile.homeCity || "e.g. Bengaluru"}
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                </div>
                <div>
                  <label htmlFor="trip-dest" className="block text-xs font-bold text-[#6B7280]">
                    Destination
                  </label>
                  <input
                    id="trip-dest"
                    type="text"
                    required
                    value={newDestination}
                    onChange={(e) => setNewDestination(e.target.value)}
                    placeholder="e.g. Madikeri, Karnataka"
                    className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="trip-dates" className="block text-xs font-bold text-[#6B7280]">
                  Dates or duration
                </label>
                <input
                  id="trip-dates"
                  type="text"
                  value={newDates}
                  onChange={(e) => setNewDates(e.target.value)}
                  placeholder="e.g. 3 nights · Jan 2027"
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <button
                type="submit"
                disabled={creatingTrip}
                className="rounded-full bg-[#141923] px-6 py-2.5 text-xs font-bold text-white disabled:opacity-50"
              >
                {creatingTrip ? "Creating…" : "Create trip plan"}
              </button>
            </form>
          )}

          {loading ? (
            <div className="rounded-[28px] bg-white p-8 text-center text-sm text-[#6B7280]">
              Loading your trips…
            </div>
          ) : trips.length === 0 ? (
            <div className="rounded-[28px] bg-white p-6 text-center shadow-xs">
              <p className="text-sm font-bold text-[#141923]">Start with a popular Indian trip plan below</p>
              <p className="mt-1 text-xs text-[#6B7280]">
                Pick any predefined itinerary or create your own custom trip in seconds.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {trips.map((t) => {
                const region = t.regionCode ? getRegionByCode(t.regionCode) : undefined;
                return (
                  <article key={t.id} className="rounded-[28px] bg-[#E6F3F6] p-4 shadow-xs">
                    <div className="mx-auto mb-3 w-32">
                      {region ? (
                        <RegionVectorArt region={region} variant="circle" />
                      ) : (
                        <img
                          src={tripArt(t.art)}
                          alt={t.destination}
                          className="aspect-square w-full rounded-full border-4 border-white object-cover shadow-sm"
                        />
                      )}
                    </div>
                    <div className="text-center">
                      <h3 className="text-base font-extrabold text-[#141923]">{t.title}</h3>
                      <p className="mt-0.5 text-xs font-medium text-[#6B7280]">
                        {t.origin} → {t.destination}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-[#141923]">{t.dates}</p>
                      <Link
                        href={`/trips/${encodeURIComponent(t.id)}?mode=preview`}
                        className="mt-3 inline-block rounded-full bg-[#EE7A44] px-5 py-2 text-xs font-bold text-white"
                      >
                        Show details
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Predefined Famous Indian Trip Plans */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-[#141923]">Popular Indian Trip Plans</h2>
          <Link href="/explore" className="inline-flex items-center gap-1 text-xs font-bold text-[#EE7A44]">
            All 36 regions <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PREDEFINED_TRIP_TEMPLATES.slice(0, 6).map((tpl) => {
            const region = getRegionByCode(tpl.regionCode);
            return (
              <article
                key={tpl.templateId}
                className="flex flex-col justify-between rounded-[28px] bg-white p-4 shadow-xs"
              >
                <div>
                  <div className="flex items-center gap-3">
                    {region && (
                      <div className="w-16 shrink-0">
                        <RegionVectorArt region={region} variant="circle" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <span className="inline-block rounded-full bg-[#FFF4EA] px-2.5 py-0.5 text-[11px] font-bold text-[#B85C14]">
                        {region?.name ?? tpl.regionCode}
                      </span>
                      <h3 className="mt-1 truncate text-base font-extrabold text-[#141923]">
                        {tpl.trip.title}
                      </h3>
                      <p className="text-xs text-[#6B7280]">{tpl.trip.dates}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#6B7280]">{tpl.tagline}</p>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={creatingTrip}
                    onClick={() => handleUseTemplate(tpl.regionCode)}
                    className="rounded-full bg-[#EE7A44] px-4 py-2 text-xs font-bold text-white transition hover:opacity-95 disabled:opacity-50"
                  >
                    Use this plan
                  </button>
                  {region && (
                    <Link
                      href={`/regions/${region.slug}`}
                      className="text-xs font-bold text-[#141923] hover:text-[#EE7A44]"
                    >
                      Explore {region.name}
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Explore 36 Regions Quick Strip */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-[#141923]">Explore States & Union Territories</h2>
          <Link href="/explore" className="inline-flex items-center gap-1 text-xs font-bold text-[#EE7A44]">
            View all 36 <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {featuredRegions.map((region) => (
            <Link
              key={region.code}
              href={`/regions/${region.slug}`}
              className="group rounded-[24px] bg-white p-3 text-center shadow-xs transition hover:-translate-y-0.5 hover:bg-[#FFF4EA]"
            >
              <div className="mx-auto w-20">
                <RegionVectorArt region={region} variant="circle" />
              </div>
              <p className="mt-2 truncate text-xs font-extrabold text-[#141923]">{region.name}</p>
              <p className="truncate text-[11px] text-[#6B7280]">{region.bestMonths}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Community Threads Spotlight */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-lg font-extrabold text-[#141923]">
            <MessageSquare className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
            Community Tips Across India
          </h2>
          <Link href="/explore" className="text-xs font-bold text-[#EE7A44]">
            Join regional threads
          </Link>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {spotlightThreads.map((thread) => {
            const region = getRegionByCode(thread.regionCode);
            return (
              <Link
                key={thread.id}
                href={region ? `/regions/${region.slug}` : "/explore"}
                className="rounded-[24px] bg-white p-4 shadow-xs transition hover:bg-[#EAF6F0]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[#FFF4EA] px-2.5 py-0.5 text-[11px] font-bold text-[#B85C14]">
                    {thread.isCuratedStarter ? "Curated Starter" : thread.authorRole}
                  </span>
                  <span className="text-[11px] font-semibold text-[#6B7280]">
                    {region?.name ?? thread.regionCode}
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-extrabold text-[#141923]">{thread.title}</h3>
                <p className="mt-1 line-clamp-3 text-xs text-[#6B7280]">{thread.body}</p>
              </Link>
            );
          })}
        </div>
      </section>

      {/* AI Place Search CTA */}
      <section className="mt-8 rounded-[28px] bg-[#141923] p-6 text-white">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F6C84C]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Smart Place & Event Discovery
            </p>
            <h2 className="mt-1 text-xl font-extrabold">
              Looking for cafes, stays, or upcoming cultural events?
            </h2>
            <p className="mt-1 text-xs text-white/75">
              Search across curated regional spots, traveler discussions, and seasonal festivals.
            </p>
          </div>
          <Link
            href="/explore#search-places"
            className="shrink-0 rounded-full bg-[#EE7A44] px-6 py-3 text-center text-xs font-bold text-white"
          >
            Open Place Search
          </Link>
        </div>
      </section>
    </AppShell>
  );
}
