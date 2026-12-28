"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  getRegionByCode,
  INDIA_REGIONS,
  listStates,
  listUnionTerritories,
  REGION_MACRO_ZONES,
  SPOT_CATEGORIES,
  type IndiaRegion,
  type PlaceSearchResponse,
  type RegionMacroZone,
  type SpotCategory,
  type UpcomingEventsResponse,
  type UserProfile,
} from "@jaaukya/shared";
import {
  Calendar,
  Compass,
  Copy,
  ExternalLink,
  Images,
  MapPin,
  MessageSquare,
  Search,
  Sparkles,
  Star,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthGate } from "@/components/AuthGate";
import { RegionVectorArt } from "@/components/RegionVectorArt";
import { ContextMenuTrigger } from "@/components/ui/ContextMenu";
import { GestureHint } from "@/components/ui/GestureHint";
import { useToast } from "@/components/ui/ToastProvider";
import type { AuthSession } from "@/lib/auth";
import { fetchRegions, fetchUpcomingEvents, searchPlaces } from "@/lib/api";
import { CONSUMER_MESSAGES, toConsumerErrorMessage } from "@/lib/errors";

type RegionFilterTab = "all" | "state" | "ut";

function ExplorePageContent({
  session,
  profile,
  signOut,
}: {
  session: AuthSession;
  profile: UserProfile;
  signOut: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [regions, setRegions] = useState<IndiaRegion[]>(() => [...INDIA_REGIONS]);

  // Directory filters
  const [typeFilter, setTypeFilter] = useState<RegionFilterTab>("all");
  const [zoneFilter, setZoneFilter] = useState<RegionMacroZone | "All">("All");
  const [directoryQuery, setDirectoryQuery] = useState("");

  // AI Place Search state
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeRegionCode, setPlaceRegionCode] = useState<string>("");
  const [placeCategory, setPlaceCategory] = useState<SpotCategory | "">("");
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [placeResult, setPlaceResult] = useState<PlaceSearchResponse | null>(null);
  const [placeError, setPlaceError] = useState("");

  // Upcoming Events state
  const [eventsRegionCode, setEventsRegionCode] = useState("IN-DL");
  const [eventsQuery, setEventsQuery] = useState("");
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [eventsResult, setEventsResult] = useState<UpcomingEventsResponse | null>(null);
  const [eventsError, setEventsError] = useState("");

  useEffect(() => {
    fetchRegions(session)
      .then((res) => setRegions(res.regions))
      .catch(() => {
        // Keep canonical 36 regions list from verified session
      });

    setLoadingEvents(true);
    fetchUpcomingEvents(session, { regionCode: "IN-DL" })
      .then(setEventsResult)
      .catch((err) => setEventsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed)))
      .finally(() => setLoadingEvents(false));
  }, [session]);

  const stateCount = useMemo(() => listStates().length, []);
  const utCount = useMemo(() => listUnionTerritories().length, []);

  const filteredRegions = useMemo(() => {
    const q = directoryQuery.trim().toLowerCase();
    return regions.filter((r) => {
      if (typeFilter !== "all" && r.type !== typeFilter) return false;
      if (zoneFilter !== "All" && r.macroZone !== zoneFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.capital.toLowerCase().includes(q) ||
        r.tagline.toLowerCase().includes(q) ||
        r.highlights.some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [regions, typeFilter, zoneFilter, directoryQuery]);

  async function handlePlaceSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !placeQuery.trim()) return;
    setSearchingPlaces(true);
    setPlaceError("");
    try {
      const res = await searchPlaces(session, {
        query: placeQuery.trim(),
        regionCode: placeRegionCode || undefined,
        category: placeCategory || undefined,
      });
      setPlaceResult(res);
    } catch (err) {
      setPlaceError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    } finally {
      setSearchingPlaces(false);
    }
  }

  async function handleEventsSearch(e?: React.FormEvent, nextRegion?: string) {
    if (e) e.preventDefault();
    if (!session) return;
    const regionCode = nextRegion ?? eventsRegionCode;
    setLoadingEvents(true);
    setEventsError("");
    try {
      const res = await fetchUpcomingEvents(session, {
        regionCode,
        query: eventsQuery.trim() || undefined,
      });
      setEventsResult(res);
    } catch (err) {
      setEventsError(toConsumerErrorMessage(err, CONSUMER_MESSAGES.fetchFailed));
    } finally {
      setLoadingEvents(false);
    }
  }

  return (
    <AppShell session={session} profile={profile} onSignOut={signOut}>
      {/* Page Title */}
      <section className="rounded-[32px] bg-[#EAF4F4] p-6 shadow-xs">
        <p className="text-xs font-extrabold uppercase tracking-wider text-[#EE7A44]">
          India Travel Directory
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#141923] sm:text-3xl">
          All {stateCount} States & {utCount} Union Territories
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-[#6B7280]">
          Browse dedicated regional guides, predefined trip plans, categorized spots, community discussions, and seasonal cultural events.
        </p>
      </section>

      {/* AI Place Search */}
      <section id="search-places" className="mt-6 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-[#141923]">Smart Place Search</h2>
        </div>
        <p className="mt-1 text-xs text-[#6B7280]">
          Search across community highlights, regional places, and curated local recommendations.
        </p>

        <search className="mt-4">
          <form onSubmit={handlePlaceSearch} className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex-1">
                <label htmlFor="place-search-query" className="visually-hidden">
                  Search places
                </label>
                <input
                  id="place-search-query"
                  name="q"
                  type="search"
                  required
                  value={placeQuery}
                  onChange={(e) => setPlaceQuery(e.target.value)}
                  placeholder="Try: Old Manali cafes, Jaipur forts, seafood in Goa…"
                  className="w-full rounded-full bg-[#F1F3F5] px-4 py-3 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
                />
              </div>
              <button
                type="submit"
                disabled={searchingPlaces || !placeQuery.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#EE7A44] px-6 py-3 text-sm font-bold text-white shadow-xs transition hover:opacity-95 disabled:opacity-50"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                {searchingPlaces ? "Searching…" : "Search places"}
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="place-region" className="block text-[11px] font-bold text-[#6B7280]">
                  State / UT (optional)
                </label>
                <select
                  id="place-region"
                  value={placeRegionCode}
                  onChange={(e) => setPlaceRegionCode(e.target.value)}
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2 text-sm outline-none"
                >
                  <option value="">All 36 regions</option>
                  {regions.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="place-category" className="block text-[11px] font-bold text-[#6B7280]">
                  Spot category (optional)
                </label>
                <select
                  id="place-category"
                  value={placeCategory}
                  onChange={(e) => setPlaceCategory(e.target.value as SpotCategory | "")}
                  className="mt-1 w-full rounded-2xl bg-[#F1F3F5] px-3.5 py-2 text-sm outline-none"
                >
                  <option value="">All categories</option>
                  {SPOT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </form>
        </search>

        {placeError && (
          <p role="alert" className="mt-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
            {placeError}
          </p>
        )}

        {placeResult && (
          <div className="mt-5 space-y-4 border-t border-[#F1F3F5] pt-4">
            <div className="rounded-2xl bg-[#FFF4EA] p-4">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[#EE7A44]">
                Place overview
              </p>
              <p className="mt-1 text-sm font-semibold text-[#141923]">{placeResult.aiOverview}</p>
              {placeResult.searchNotice && (
                <p className="mt-2 text-xs text-[#6B7280]">{placeResult.searchNotice}</p>
              )}
            </div>

            {placeResult.spots.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-extrabold text-[#141923]">
                  Matching spots ({placeResult.spots.length})
                </h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {placeResult.spots.map((spot) => {
                    const reg = getRegionByCode(spot.regionCode);
                    return (
                      <div key={spot.id} className="rounded-2xl bg-[#FAF8F5] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#EE7A44]">
                            {spot.category}
                          </span>
                          {spot.averageRating > 0 && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#141923]">
                              <Star className="h-3.5 w-3.5 fill-[#F6C84C] text-[#F6C84C]" aria-hidden="true" />
                              {spot.averageRating.toFixed(1)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm font-extrabold text-[#141923]">{spot.name}</p>
                        <p className="text-xs text-[#6B7280]">
                          {spot.city} · {reg?.name ?? spot.regionCode}
                        </p>
                        <p className="mt-1 text-xs text-[#6B7280]">{spot.summary}</p>
                        {reg && (
                          <Link
                            href={`/regions/${reg.slug}`}
                            className="mt-2 inline-block text-xs font-bold text-[#EE7A44]"
                          >
                            View in {reg.name} →
                          </Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {placeResult.communityMentions.length > 0 && (
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-extrabold text-[#141923]">
                  <MessageSquare className="h-4 w-4 text-[#EE7A44]" aria-hidden="true" />
                  Community mentions ({placeResult.communityMentions.length})
                </h3>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {placeResult.communityMentions.map((thread) => {
                    const reg = getRegionByCode(thread.regionCode);
                    return (
                      <div key={thread.id} className="rounded-2xl bg-[#EAF4F4] p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#141923]">
                            {thread.isCuratedStarter
                              ? "Curated Starter"
                              : thread.authorType === "parent"
                                ? "Guardian"
                                : "Traveler"}
                          </span>
                          <span className="text-[11px] font-semibold text-[#6B7280]">
                            {reg?.name ?? thread.regionCode}
                          </span>
                        </div>
                        <p className="mt-1.5 text-sm font-bold text-[#141923]">{thread.title}</p>
                        <p className="mt-1 line-clamp-2 text-xs text-[#6B7280]">{thread.body}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {placeResult.externalResults.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-extrabold text-[#141923]">More from the web</h3>
                <ul className="space-y-2">
                  {placeResult.externalResults.map((item) => (
                    <li key={item.url} className="rounded-2xl bg-[#FAF8F5] p-3 text-xs">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-[#141923] hover:text-[#EE7A44]"
                      >
                        {item.title}
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      <p className="mt-1 text-[#6B7280]">{item.snippet}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* All 36 States & Union Territories Directory */}
      <section className="mt-8">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="text-lg font-extrabold text-[#141923]">
            Browse Regions ({filteredRegions.length})
          </h2>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "all", label: `All (${regions.length})` },
                { id: "state", label: `States (${stateCount})` },
                { id: "ut", label: `Union Territories (${utCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                  typeFilter === tab.id
                    ? "bg-[#141923] text-white"
                    : "bg-white text-[#6B7280] hover:bg-[#FCE0CE]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
          <search className="flex-1">
            <label htmlFor="region-filter-input" className="visually-hidden">
              Filter states and union territories
            </label>
            <input
              id="region-filter-input"
              type="search"
              value={directoryQuery}
              onChange={(e) => setDirectoryQuery(e.target.value)}
              placeholder="Filter by state, UT, capital, or highlight…"
              className="w-full rounded-full bg-white px-4 py-2.5 text-base shadow-xs outline-none focus:ring-2 focus:ring-[#EE7A44]"
            />
          </search>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setZoneFilter("All")}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${
                zoneFilter === "All" ? "bg-[#EE7A44] text-white" : "bg-white text-[#6B7280]"
              }`}
            >
              All zones
            </button>
            {REGION_MACRO_ZONES.map((zone) => (
              <button
                key={zone}
                type="button"
                onClick={() => setZoneFilter(zone)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${
                  zoneFilter === zone ? "bg-[#EE7A44] text-white" : "bg-white text-[#6B7280]"
                }`}
              >
                {zone}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3">
          <GestureHint
            storageKey="explore_region_context_hint"
            text="Right-click or hold any State / UT card to jump to its stories, events, or copy link"
          />
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredRegions.map((region) => (
            <ContextMenuTrigger
              key={region.code}
              title={`${region.name} (${region.code})`}
              items={[
                {
                  id: "open",
                  label: `Open ${region.name} guide`,
                  icon: <Compass size={14} />,
                  onSelect: () => router.push(`/regions/${region.slug}`),
                },
                {
                  id: "events",
                  label: `See events in ${region.name}`,
                  icon: <Calendar size={14} />,
                  onSelect: () => {
                    setEventsRegionCode(region.code);
                    void handleEventsSearch(undefined, region.code);
                    document.getElementById("events-region")?.scrollIntoView({ behavior: "smooth", block: "center" });
                  },
                },
                {
                  id: "stories",
                  label: "Browse Stories & Reels",
                  icon: <Images size={14} />,
                  onSelect: () => router.push("/community"),
                },
                {
                  id: "copy",
                  label: "Copy region link",
                  icon: <Copy size={14} />,
                  onSelect: () => {
                    const url = `${window.location.origin}/regions/${region.slug}`;
                    void navigator.clipboard?.writeText(url).then(() => {
                      toast({ message: `${region.name} link copied!`, tone: "success" });
                    });
                  },
                },
              ]}
            >
            <Link
              href={`/regions/${region.slug}`}
              className="group flex h-full flex-col justify-between rounded-[28px] bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:bg-[#FFF4EA]"
            >
              <div>
                <div className="flex items-center gap-3.5">
                  <div className="w-20 shrink-0">
                    <RegionVectorArt region={region} variant="circle" />
                  </div>
                  <div className="min-w-0">
                    <span className="inline-block rounded-full bg-[#EAF4F4] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#141923]">
                      {region.type === "ut" ? "Union Territory" : "State"} · {region.macroZone}
                    </span>
                    <h3 className="mt-1 truncate text-base font-extrabold text-[#141923]">
                      {region.name}
                    </h3>
                    <p className="flex items-center gap-1 text-xs text-[#6B7280]">
                      <MapPin className="h-3 w-3 text-[#EE7A44]" aria-hidden="true" />
                      {region.capital} · {region.bestMonths}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-[#6B7280]">{region.tagline}</p>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {region.highlights.slice(0, 3).map((hl) => (
                  <span
                    key={hl}
                    className="rounded-full bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-semibold text-[#141923]"
                  >
                    {hl}
                  </span>
                ))}
              </div>
            </Link>
            </ContextMenuTrigger>
          ))}
        </div>
      </section>

      {/* Upcoming Events Discovery */}
      <section className="mt-8 rounded-[28px] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2">
          <Calendar className="h-5 w-5 text-[#EE7A44]" aria-hidden="true" />
          <h2 className="text-lg font-extrabold text-[#141923]">Upcoming Cultural & Seasonal Events</h2>
        </div>

        <form onSubmit={(e) => handleEventsSearch(e)} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <div>
            <label htmlFor="events-region" className="visually-hidden">
              Select region for events
            </label>
            <select
              id="events-region"
              value={eventsRegionCode}
              onChange={(e) => {
                setEventsRegionCode(e.target.value);
                void handleEventsSearch(undefined, e.target.value);
              }}
              className="w-full rounded-full bg-[#F1F3F5] px-4 py-2.5 text-sm outline-none"
            >
              {regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="events-query" className="visually-hidden">
              Filter events
            </label>
            <input
              id="events-query"
              type="search"
              value={eventsQuery}
              onChange={(e) => setEventsQuery(e.target.value)}
              placeholder="Filter festivals, music, craft fairs…"
              className="w-full rounded-full bg-[#F1F3F5] px-4 py-2.5 text-base outline-none focus:ring-2 focus:ring-[#EE7A44]"
            />
          </div>
          <button
            type="submit"
            disabled={loadingEvents}
            className="rounded-full bg-[#141923] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
          >
            {loadingEvents ? "Loading…" : "Find events"}
          </button>
        </form>

        {eventsError && (
          <p role="alert" className="mt-3 rounded-2xl bg-[#FCE0CE] px-4 py-2.5 text-xs font-bold text-[#B85C14]">
            {eventsError}
          </p>
        )}

        {eventsResult && (
          <div className="mt-4 space-y-3">
            <div className="rounded-2xl bg-[#EAF6F0] p-3.5">
              <p className="text-sm font-semibold text-[#141923]">{eventsResult.aiOverview}</p>
              {eventsResult.notice && (
                <p className="mt-1 text-xs text-[#6B7280]">{eventsResult.notice}</p>
              )}
            </div>

            {eventsResult.events.length === 0 ? (
              <p className="text-xs text-[#6B7280]">No matching events listed for this filter.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {eventsResult.events.map((evt) => (
                  <article key={evt.id} className="rounded-2xl bg-[#FAF8F5] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#EE7A44]">
                        {evt.category}
                      </span>
                      <span className="text-[11px] font-semibold text-[#6B7280]">{evt.dateLabel}</span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-extrabold text-[#141923]">{evt.title}</h3>
                    <p className="text-xs font-semibold text-[#6B7280]">{evt.venue}</p>
                    <p className="mt-1 text-xs text-[#6B7280]">{evt.summary}</p>
                    {evt.sourceUrl && (
                      <a
                        href={evt.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#EE7A44]"
                      >
                        Event details <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </AppShell>
  );
}

export default function ExplorePage() {
  return (
    <AuthGate>
      {({ session, profile, signOut }) => (
        <ExplorePageContent session={session} profile={profile} signOut={signOut} />
      )}
    </AuthGate>
  );
}
