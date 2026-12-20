"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activePlan,
  findNextCheckpoint,
  googleMapsUrlFor,
  type NamedWaypoint,
  type Trip,
} from "@jaaukya/shared";
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Radio,
  Search,
  Send,
} from "lucide-react";
import type { AuthSession } from "@/lib/auth";
import {
  estimateLocationRoute,
  fetchTripUpdates,
  postTripUpdate,
  searchLocationPlaces,
  type LocationSearchResult,
  type TripQuickUpdate,
} from "@/lib/api";

function osmEmbedUrl(lat: number, lng: number): string {
  const delta = 0.035;
  const bbox = `${(lng - delta).toFixed(5)},${(lat - delta).toFixed(5)},${(lng + delta).toFixed(5)},${(lat + delta).toFixed(5)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

export function TripMapCard({
  session,
  trip,
  canEdit,
  onSaveTrip,
}: {
  session: AuthSession;
  trip: Trip;
  canEdit: boolean;
  onSaveTrip?: (updated: Trip) => Promise<void>;
}) {
  const plan = activePlan(trip);
  const waypoints = useMemo<NamedWaypoint[]>(() => {
    const list: NamedWaypoint[] = [];
    if (trip.originCoords) {
      list.push({
        id: "origin",
        label: trip.origin || "Starting point",
        kind: "origin",
        point: trip.originCoords,
        mapUrl: googleMapsUrlFor(trip.originCoords, trip.origin),
      });
    }
    if (trip.destinationCoords) {
      list.push({
        id: "destination",
        label: trip.destination || trip.title,
        kind: "destination",
        point: trip.destinationCoords,
        mapUrl: googleMapsUrlFor(trip.destinationCoords, trip.destination),
      });
    }
    for (const p of plan.places ?? []) {
      if (p.latitude !== undefined && p.longitude !== undefined) {
        list.push({
          id: p.id,
          label: p.name,
          kind: "stay",
          point: { lat: p.latitude, lng: p.longitude },
          mapUrl: p.mapUrl || googleMapsUrlFor({ lat: p.latitude, lng: p.longitude }, p.name),
        });
      }
    }
    for (const s of plan.itinerary ?? []) {
      if (s.latitude !== undefined && s.longitude !== undefined) {
        list.push({
          id: `stop-${s.day}-${s.time}-${s.title}`,
          label: s.title,
          kind: "stop",
          point: { lat: s.latitude, lng: s.longitude },
          mapUrl: s.mapUrl || googleMapsUrlFor({ lat: s.latitude, lng: s.longitude }, s.title),
        });
      }
    }
    return list;
  }, [plan.itinerary, plan.places, trip.destination, trip.destinationCoords, trip.origin, trip.originCoords, trip.title]);

  const [selectedId, setSelectedId] = useState<string>("");
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [sharingLive, setSharingLive] = useState(false);
  const [autoCheckIn, setAutoCheckIn] = useState(false);
  const [routeSummary, setRouteSummary] = useState<{ distanceKm: number; etaLabel: string; label: string } | null>(null);
  const [updates, setUpdates] = useState<TripQuickUpdate[]>([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [sendingCheckIn, setSendingCheckIn] = useState(false);

  // Place search drawer
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<LocationSearchResult[]>([]);

  const watchIdRef = useRef<number | null>(null);
  const autoSentIdsRef = useRef<Set<string>>(new Set());

  const activeWaypoint = waypoints.find((w) => w.id === selectedId) ?? waypoints[0] ?? null;
  const focusPoint = liveCoords ?? activeWaypoint?.point ?? { lat: 28.6139, lng: 77.209 };

  useEffect(() => {
    fetchTripUpdates(session, trip.id)
      .then(setUpdates)
      .catch(() => {});
  }, [session, trip.id]);

  const latestSharedFix = useMemo(
    () => updates.find((u) => u.latitude !== undefined && u.longitude !== undefined) ?? null,
    [updates]
  );

  const sendCheckIn = useCallback(
    async (opts: {
      kind: "departed" | "arrived" | "hotel_checkin" | "live_location" | "custom";
      message: string;
      coords?: { lat: number; lng: number; accuracy?: number } | null;
      checkpointName?: string;
      autoDetected?: boolean;
    }) => {
      if (sendingCheckIn) return;
      setSendingCheckIn(true);
      setStatusMsg("");
      try {
        const saved = await postTripUpdate(session, trip.id, {
          kind: opts.kind,
          message: opts.message,
          latitude: opts.coords?.lat,
          longitude: opts.coords?.lng,
          accuracyMeters: opts.coords?.accuracy,
          checkpointName: opts.checkpointName,
          autoDetected: opts.autoDetected,
        });
        setUpdates((prev) => [saved, ...prev]);
        setStatusMsg(opts.checkpointName ? `Update sent: ${opts.checkpointName}` : "Check-in shared with your dear ones.");
      } catch {
        setStatusMsg("Couldn’t share this update right now. Try again.");
      } finally {
        setSendingCheckIn(false);
      }
    },
    [sendingCheckIn, session, trip.id]
  );

  // Live location tracking & automatic ETA / arrival check
  useEffect(() => {
    if (!sharingLive) {
      if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setStatusMsg("Location isn’t available on this browser.");
      setSharingLive(false);
      return;
    }
    const id = navigator.geolocation.watchPosition(
      async (pos) => {
        const current = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        setLiveCoords(current);
        const nextCp = findNextCheckpoint(current, waypoints);
        if (nextCp) {
          try {
            const leg = await estimateLocationRoute(session, current, nextCp.waypoint.point);
            setRouteSummary({ distanceKm: leg.distanceKm, etaLabel: leg.etaLabel, label: nextCp.waypoint.label });
          } catch {
            setRouteSummary({ distanceKm: nextCp.distanceKm, etaLabel: nextCp.etaLabel, label: nextCp.waypoint.label });
          }
          if (autoCheckIn && nextCp.arrived && !autoSentIdsRef.current.has(nextCp.waypoint.id)) {
            autoSentIdsRef.current.add(nextCp.waypoint.id);
            await sendCheckIn({
              kind: "arrived",
              message: `Reached ${nextCp.waypoint.label}`,
              coords: current,
              checkpointName: nextCp.waypoint.label,
              autoDetected: true,
            });
          }
        }
      },
      () => {
        setStatusMsg("Couldn’t get your live location. Check browser location permission.");
        setSharingLive(false);
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
    watchIdRef.current = id;
    return () => {
      navigator.geolocation.clearWatch(id);
      watchIdRef.current = null;
    };
  }, [autoCheckIn, sendCheckIn, session, sharingLive, waypoints]);

  async function runSearch() {
    if (searchQuery.trim().length < 2) return;
    setSearching(true);
    setStatusMsg("");
    try {
      const results = await searchLocationPlaces(session, searchQuery.trim(), trip.regionCode);
      setSearchResults(results);
      if (results.length === 0) setStatusMsg("No matching places found. Try a broader name.");
    } catch {
      setStatusMsg("Couldn’t search places right now.");
    } finally {
      setSearching(false);
    }
  }

  async function savePlaceToTrip(place: LocationSearchResult) {
    if (!onSaveTrip) return;
    const nextPlaces = [
      ...(plan.places ?? []),
      {
        id: `pl-${Date.now()}`,
        name: place.name.slice(0, 120),
        category: place.category === "hotel" ? ("stay" as const) : ("activity" as const),
        city: place.city.slice(0, 80),
        mapUrl: place.mapUrl,
        latitude: place.latitude,
        longitude: place.longitude,
        reviewUrl: "",
        reviewSourceLabel: "",
        notedRating: "",
        notes: place.address.slice(0, 200),
        quotedAmountPaise: null,
      },
    ];
    const nextOptions = trip.options.map((opt, idx) =>
      idx === trip.selected ? { ...opt, places: nextPlaces } : opt
    );
    const updatedTrip: Trip = {
      ...trip,
      options: nextOptions,
      destinationCoords: trip.destinationCoords ?? { lat: place.latitude, lng: place.longitude },
    };
    await onSaveTrip(updatedTrip);
    setShowSearch(false);
    setSearchQuery("");
    setSearchResults([]);
    setStatusMsg(`Saved ${place.name} onto your trip map.`);
  }

  return (
    <section className="rounded-[28px] bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EAF4F4] text-[#123f42]">
            <Compass className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-extrabold text-[#141923]">Trip Map & Check-ins</h2>
            <p className="text-xs text-[#6B7280]">
              {waypoints.length > 0
                ? `${waypoints.length} saved place${waypoints.length === 1 ? "" : "s"} pinned`
                : "Pin stays & stops to see live distance and ETA"}
            </p>
          </div>
        </div>
        {canEdit && onSaveTrip && (
          <button
            type="button"
            onClick={() => setShowSearch((s) => !s)}
            className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3.5 py-1.5 text-xs font-extrabold text-[#B85C14]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add place
          </button>
        )}
      </div>

      {/* Inline Place Search */}
      {showSearch && (
        <div className="mt-3 space-y-2 rounded-2xl bg-[#FAF8F5] p-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void runSearch();
                }
              }}
              placeholder="Search hotel, cafe, checkpoint…"
              className="min-w-0 flex-1 rounded-full border border-[#ECEFF3] bg-white px-3.5 py-2 text-xs outline-none focus:border-[#EE7A44]"
            />
            <button
              type="button"
              disabled={searching}
              onClick={() => void runSearch()}
              className="inline-flex items-center gap-1 rounded-full bg-[#123f42] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              Find
            </button>
          </div>
          {searchResults.length > 0 && (
            <div className="divide-y divide-[#ECEFF3] rounded-xl bg-white">
              {searchResults.map((place) => (
                <button
                  key={place.placeId}
                  type="button"
                  onClick={() => void savePlaceToTrip(place)}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs hover:bg-[#EAF4F4]/50"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-[#EE7A44]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold text-[#141923]">{place.name}</span>
                    <span className="block truncate text-[11px] text-[#6B7280]">{place.address || place.city}</span>
                  </span>
                  <span className="shrink-0 font-bold text-[#123f42]">Save</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Embedded Map */}
      <div className="mt-3 overflow-hidden rounded-2xl border border-[#ECEFF3] bg-[#EAF4F4]">
        <iframe
          title="Trip map"
          src={osmEmbedUrl(focusPoint.lat, focusPoint.lng)}
          className="h-56 w-full border-0"
          loading="lazy"
        />
      </div>

      {/* Saved Waypoint Pills */}
      {waypoints.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {waypoints.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setSelectedId(w.id)}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition ${
                activeWaypoint?.id === w.id
                  ? "bg-[#123f42] text-white"
                  : "bg-[#FAF8F5] text-[#485565] hover:bg-[#EAF4F4]"
              }`}
            >
              <MapPin className="h-3 w-3" />
              {w.label}
            </button>
          ))}
          {activeWaypoint?.mapUrl && (
            <a
              href={activeWaypoint.mapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[#FFF4EA] px-3 py-1 text-xs font-bold text-[#B85C14]"
            >
              Directions <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {/* Live Location, ETA & Quick Check-ins */}
      <div className="mt-3 space-y-2.5 rounded-2xl bg-[#FAF8F5] p-3">
        {routeSummary && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs">
            <span className="flex items-center gap-1.5 font-bold text-[#141923]">
              <Navigation className="h-3.5 w-3.5 text-[#EE7A44]" />
              Next: {routeSummary.label}
            </span>
            <span className="font-extrabold text-[#123f42]">
              {routeSummary.distanceKm} km · {routeSummary.etaLabel}
            </span>
          </div>
        )}

        {canEdit && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSharingLive((on) => !on)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                  sharingLive ? "bg-[#1D7A56] text-white" : "bg-[#141923] text-white"
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                {sharingLive ? "Live location ON" : "Start live tracking"}
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#485565]">
                <input
                  type="checkbox"
                  checked={autoCheckIn}
                  onChange={(e) => setAutoCheckIn(e.target.checked)}
                />
                Auto check-in at stops
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={sendingCheckIn}
                onClick={() =>
                  void sendCheckIn({
                    kind: "departed",
                    message: `Departed from ${trip.origin || "starting point"}`,
                    coords: liveCoords,
                  })
                }
                className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#141923] shadow-xs"
              >
                <Send className="h-3 w-3 text-[#EE7A44]" />
                Departed
              </button>
              <button
                type="button"
                disabled={sendingCheckIn}
                onClick={() =>
                  void sendCheckIn({
                    kind: "arrived",
                    message: `Reached ${activeWaypoint?.label || trip.destination || "checkpoint"}`,
                    coords: liveCoords,
                    checkpointName: activeWaypoint?.label || trip.destination,
                  })
                }
                className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#141923] shadow-xs"
              >
                <CheckCircle2 className="h-3 w-3 text-[#1D7A56]" />
                Reached {activeWaypoint?.label || "stop"}
              </button>
              <button
                type="button"
                disabled={sendingCheckIn}
                onClick={() =>
                  void sendCheckIn({
                    kind: "hotel_checkin",
                    message: `Checked in at ${plan.stay || "stay"}`,
                    coords: liveCoords,
                    checkpointName: plan.stay || undefined,
                  })
                }
                className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-[#141923] shadow-xs"
              >
                At stay
              </button>
            </div>
          </>
        )}

        {!canEdit && latestSharedFix && (
          <div className="rounded-xl bg-white px-3 py-2 text-xs">
            <p className="font-bold text-[#141923]">
              Latest check-in: {latestSharedFix.message}
            </p>
            <p className="text-[11px] text-[#6B7280]">
              {new Date(latestSharedFix.createdAt).toLocaleString()}
              {latestSharedFix.checkpointName ? ` · ${latestSharedFix.checkpointName}` : ""}
            </p>
            <a
              href={googleMapsUrlFor(
                { lat: latestSharedFix.latitude!, lng: latestSharedFix.longitude! },
                latestSharedFix.checkpointName
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 font-bold text-[#123f42] hover:underline"
            >
              View on map <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {statusMsg && (
          <p role="status" className="text-xs font-bold text-[#B85C14]">
            {statusMsg}
          </p>
        )}
      </div>
    </section>
  );
}
