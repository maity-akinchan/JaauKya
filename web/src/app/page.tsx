"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  getRegionByCode,
  INDIA_REGIONS,
  SEEDED_SPOTS, haversineKm, estimateRouteLeg, type GeoPoint,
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
  Copy,
  MapPin,
  MessageSquare,
  Plus,
  Share2,
  Sparkles,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { ModeSwitchOverlay, ModeToggleSwitch } from "@/components/ModeSwitchOverlay";
import { NewTripWizard } from "@/components/NewTripWizard";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { GestureHint } from "@/components/ui/GestureHint";
import { useToast } from "@/components/ui/ToastProvider";
import { isAdminSession, type AuthSession } from "@/lib/auth";
import {
  createCustomTrip,
  createTripFromRegion,
  loadDashboardData,
  estimateLocationRoute,
  saveProfile,
  type InboxProposal,
} from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

const tripArt = (index: number) => `/trips/trip${index >= 0 && index <= 3 ? index : 0}.webp`;

function HomePageContent({
  session,
  profile: initialProfile,
  updateProfile,
  signOut,
}: {
  session: AuthSession;
  profile: UserProfile;
  updateProfile: (next: UserProfile) => void;
  signOut: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [profile, setProfile] = useState<UserProfile>(initialProfile);
  const [switchingMode, setSwitchingMode] = useState<"parent" | "traveler" | null>(null);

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
    setProfile(initialProfile);
  }, [initialProfile]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("newTrip") === "1") {
      setShowNewTrip(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    async function loadDashboard(active: AuthSession) {
      try {
        const data = await loadDashboardData(active);
        if (cancelled) return;
        setProfile(data.profile);
        setProposals(data.proposals);
        setTrips(data.trips);
        setCircle(data.circle);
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

  const [here, setHere] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  function locate() {
    setLocationError("");
    setHere(null);
    if (!navigator.geolocation) return setLocationError("Location unavailable");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({coords}) => {
      setHere({lat: coords.latitude, lng: coords.longitude});
      setLocating(false);
    }, () => {
      setLocationError("Location unavailable. Check browser permissions.");
      setLocating(false);
    }, {timeout: 15000, maximumAge: 60000});
  }
  useEffect(() => {
    let active = true;
    navigator.permissions?.query({name: "geolocation"}).then(permission => {
      if (active && permission.state === "granted") locate();
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const featuredRegions = (here ? [...INDIA_REGIONS].sort((a,b) =>
    haversineKm(here, a.centroid) - haversineKm(here, b.centroid)) : INDIA_REGIONS).slice(0, 6);
  const spots = here ? SEEDED_SPOTS.flatMap(spot => {
    const region = getRegionByCode(spot.regionCode);
    return region && spot.coordinates ? [{ title: spot.name, city: spot.city, point: spot.coordinates,
      href: "/regions/" + region.slug, km: haversineKm(here, spot.coordinates) }] : [];
  }).sort((a,b) => a.km - b.km) : [];
  const nearby = here ? [...spots, ...trips.flatMap(t => t.destinationCoords ? [{
    title: t.title, city: "", point: t.destinationCoords, href: "/trips/" + encodeURIComponent(t.id),
    km: haversineKm(here, t.destinationCoords),
  }] : [])].filter(item => item.km <= 250).sort((a,b) => a.km - b.km).slice(0,3) : [];
  const currentLabel = here ? (spots[0]?.km <= 25 && spots[0].city ? "Near " + spots[0].city : "Current location") : undefined;
  const spotlightThreads = SEEDED_COMMUNITY_THREADS.slice(0, 3);
  const isAdmin = isAdminSession(session);
  const isParent = profile.role === "parent";

  async function handleSwitchMode() {
    if (isAdmin || switchingMode) return;
    const nextRole: "parent" | "traveler" = isParent ? "traveler" : "parent";
    setSwitchingMode(nextRole);
    setError("");
    const startedAt = Date.now();
    try {
      const updated = await saveProfile(session, {
        displayName: profile.displayName,
        email: session.email,
        role: nextRole,
        homeCity: profile.homeCity,
        homeRegionCode: profile.homeRegionCode,
        preferredLanguage: profile.preferredLanguage,
        onboardingCompleted: true,
      });
      setProfile(updated);
      updateProfile(updated);
      const data = await loadDashboardData(session);
      setProposals(data.proposals);
      setTrips(data.trips);
      setCircle(data.circle);
    } catch (err) {
      setError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.saveFailed));
    } finally {
      const remaining = Math.max(0, 950 - (Date.now() - startedAt));
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      setSwitchingMode(null);
    }
  }

  return (
    <AppShell location={currentLabel} session={session} profile={profile} onSignOut={signOut}>
      {switchingMode && <ModeSwitchOverlay mode={switchingMode} />}

      {/* Trip planning and family review entry points */}
      <section className="relative isolate overflow-hidden rounded-[32px] bg-[#EAF4F4] p-6 shadow-xs sm:p-7">
        <img src="/regions/himachal-pradesh.webp" alt="" className="pointer-events-none absolute inset-y-0 right-0 -z-20 h-full w-2/3 object-cover object-center" fetchPriority="high" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-[#EAF4F4] from-30% via-[#EAF4F4]/95 via-55% to-[#EAF4F4]/25" />
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#141923] sm:text-3xl">
              Hi, {profile.displayName || "Traveler"}
            </h1>
            <p className="mt-1 text-sm text-[#6B7280]">
              {isParent ? "Review plans from dear ones & explore India." : "Plan with friends. Share with dear ones."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isAdmin && (
              <ModeToggleSwitch
                isGuardianMode={isParent}
                disabled={Boolean(switchingMode)}
                onToggle={() => void handleSwitchMode()}
              />
            )}
            <Link
              href={isParent ? "#family-proposals" : "#my-trips"}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white transition hover:opacity-90"
            >
              {isParent ? "Review plans" : "My trips"}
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

      <section className="mt-4">
        <button type="button" disabled={locating} onClick={locate} className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-[#123f42]">
          <MapPin size={16}/>{locating ? "Locating…" : here ? "Refresh nearby trips" : "Find trips near me"}
        </button>
        {locationError && <p role="status" className="text-sm">{locationError}</p>}
        {here && !nearby.length && <p className="text-sm">No mapped trips within 250 km.</p>}
        {here && <div className="mt-2 grid gap-2 sm:grid-cols-3">{nearby.map(item =>
          <Link key={item.href + item.title} href={item.href} className="min-w-0 rounded-2xl bg-[#EAF4F4] p-4">
            <strong className="block truncate text-sm">{item.title}</strong>
            <DriveEstimate session={session} from={here} to={item.point}/>
          </Link>)}</div>}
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
      {(isParent || proposals.length > 0) && (
        <section id="family-proposals" className="mt-6 scroll-mt-4">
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
      )}
      {!isParent && (
        <section id="my-trips" className="mt-6 scroll-mt-4">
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
            <NewTripWizard
              session={session}
              firstName={(profile.displayName || session.name || "Friend").split(" ")[0]}
              defaultOrigin={profile.homeCity || ""}
              circle={circle}
              onClose={() => setShowNewTrip(false)}
              onCreated={(created) => {
                setTrips((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
                setShowNewTrip(false);
                router.push(`/trips/${encodeURIComponent(created.id)}?mode=preview`);
              }}
            />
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
            <>
            <GestureHint
              storageKey="home_trip_context_hint"
              text="Right-click or hold any trip card for quick links"
              className="mb-3"
            />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {trips.map((t) => {
                const region = t.regionCode ? getRegionByCode(t.regionCode) : undefined;
                const tripUrl = `/trips/${encodeURIComponent(t.id)}?mode=preview`;
                return (
                  <ContextMenuTrigger
                    key={t.id}
                    title={t.title}
                    items={[
                      {
                        id: "open",
                        label: "Open trip planner",
                        icon: <Compass size={14} />,
                        onSelect: () => router.push(tripUrl),
                      },
                      {
                        id: "family",
                        label: "Family Review proposals",
                        icon: <Share2 size={14} />,
                        onSelect: () => router.push(`${tripUrl}#family-proposals-title`),
                      },
                      {
                        id: "copy",
                        label: "Copy trip summary",
                        icon: <Copy size={14} />,
                        onSelect: () => {
                          const summary = `${t.title} (${t.origin} → ${t.destination}, ${t.dates})`;
                          void navigator.clipboard?.writeText(summary).then(() => {
                            toast({ message: "Trip summary copied!", tone: "success" });
                          });
                        },
                      },
                    ]}
                  >
                  <article className="h-full rounded-[28px] bg-[#E6F3F6] p-4 shadow-xs transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-sm">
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
                        href={tripUrl}
                        className="mt-3 inline-block rounded-full bg-[#EE7A44] px-5 py-2 text-xs font-bold text-white transition hover:brightness-105"
                      >
                        Show details
                      </Link>
                    </div>
                  </article>
                  </ContextMenuTrigger>
                );
              })}
            </div>
            </>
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
          {PREDEFINED_TRIP_TEMPLATES.slice(0, 3).map((tpl) => {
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

export default function HomePage() {
  return (
    <AuthGate>
      {({ session, profile, updateProfile, signOut }) => (
        <HomePageContent
          session={session}
          profile={profile}
          updateProfile={updateProfile}
          signOut={signOut}
        />
      )}
    </AuthGate>
  );
}

function DriveEstimate({ session, from, to }: {session: AuthSession; from: GeoPoint; to: GeoPoint}) {
  const [label, setLabel] = useState("");
  useEffect(() => {
    let active = true;
    setLabel("");
    estimateLocationRoute(session, from, to, "car").catch(() => estimateRouteLeg(from, to, "car")).then(route => {
      if (active) setLabel(route.distanceKm + " km · " + route.etaLabel + (route.basis === "location_route" ? " drive" : " approx."));
    });
    return () => { active = false; };
  }, [session, from, to]);
  return <span className="text-xs">{label || "Estimating drive…"}</span>;
}
