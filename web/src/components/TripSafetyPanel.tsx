"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { activePlan, type Spot, type Stop, type Trip } from "@jaaukya/shared";
import { Clock, MapPin, Navigation, LocateFixed, ShieldCheck, Plus, RefreshCw } from "lucide-react";
import { searchPlaces } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";
import { ApiClientError, toConsumerErrorMessage } from "@/lib/errors";
import {
  distanceBetween, formatDistance, formatDuration, safetyRequest, saveTripWaypoints, validPoint,
  type CheckInKind, type LivePoint, type Point, type RouteEstimate, type SafetyData, type Sharing,
} from "@/lib/trip-safety";

const button = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-[#141923] px-4 py-2 text-xs font-bold text-white disabled:opacity-40";
const paleButton = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-[#EAF4F4] px-4 py-2 text-xs font-bold text-[#141923] disabled:opacity-40";
const input = "w-full rounded-xl border border-[#E6E7E9] bg-white px-3 py-2.5 text-sm text-[#141923]";
type Waypoint = Point & { key: string; title: string; detail: string };
type MapMarker = Point & { key: string; label: string; live?: boolean };

function plannedPoints(trip: Trip): Waypoint[] {
  const plan = activePlan(trip);
  const stops = [...plan.itinerary].sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
  const itinerary = stops.flatMap((stop, index) => {
    const point = { latitude: stop.latitude ?? NaN, longitude: stop.longitude ?? NaN };
    return validPoint(point) ? [{ ...point, key: `stop-${index}-${stop.title}`, title: stop.title, detail: `Day ${stop.day} · ${stop.time}` }] : [];
  });
  const places = (plan.places ?? []).flatMap((place) => {
    const point = { latitude: place.latitude ?? NaN, longitude: place.longitude ?? NaN };
    return validPoint(point) && !itinerary.some((item) => item.title === place.name && distanceBetween(item, point) < 10)
      ? [{ ...point, key: `place-${place.id}`, title: place.name, detail: place.city || place.category.replaceAll("_", " ") }]
      : [];
  });
  return [...itinerary, ...places];
}

function currentFix(position: GeolocationPosition): (Point & { accuracyMeters: number }) | null {
  const { latitude, longitude, accuracy } = position.coords;
  const point = { latitude, longitude, accuracyMeters: accuracy };
  return validPoint(point) && Number.isFinite(accuracy) && accuracy > 0 &&
    Date.now() - position.timestamp < 60_000 && position.timestamp <= Date.now() ? point : null;
}

function TripMap({ session, tripId, markers }: { session: AuthSession; tripId: string; markers: MapMarker[] }) {
  const [mapImage, setMapImage] = useState<{ pointsJson: string; src: string } | null>(null);
  const pointsJson = JSON.stringify(markers.slice(0, 20).map(({ latitude, longitude }) => ({ latitude, longitude })));
  useEffect(() => {
    setMapImage(null);
    if (pointsJson === "[]") return;
    const controller = new AbortController();
    void safetyRequest<{ imageBase64?: string; contentType?: string }>(
      session, tripId, "/map", "POST", { points: JSON.parse(pointsJson) }, controller.signal,
    ).then((result) => {
      if (controller.signal.aborted || !result.imageBase64 ||
          !["image/png", "image/jpeg"].includes(result.contentType ?? "")) return;
      setMapImage({ pointsJson, src: `data:${result.contentType};base64,${result.imageBase64}` });
    }).catch(() => { /* Offline / unavailable map: use the private coordinate overview. */ });
    return () => controller.abort();
  }, [session, tripId, pointsJson]);

  if (!markers.length) return <div className="flex min-h-36 items-center justify-center rounded-[20px] bg-[#EAF4F4] p-5 text-center text-sm text-[#485565]">
    <div><MapPin className="mx-auto mb-2 h-6 w-6 text-[#B85C14]" aria-hidden="true" />Add places to your plan to see them here.</div>
  </div>;

  const latitudes = markers.map(m => m.latitude);
  const longitudes = markers.map(m => m.longitude);
  const minLat = Math.min(...latitudes), minLng = Math.min(...longitudes);
  const spanLat = Math.max(...latitudes) - minLat || 0.001;
  const spanLng = Math.max(...longitudes) - minLng || 0.001;
  return (
    <div className="overflow-hidden rounded-[20px] border border-[#DEEBE7]">
      {mapImage?.pointsJson === pointsJson ? <img className="h-auto min-h-40 w-full object-contain" src={mapImage.src} alt="Map of planned places and available shared locations" /> :
        <div className="relative h-52 overflow-hidden bg-[#EAF4F4]" style={{ backgroundImage: "linear-gradient(#D8E9E3 1px,transparent 1px),linear-gradient(90deg,#D8E9E3 1px,transparent 1px)", backgroundSize: "22px 22px" }} aria-label="Approximate coordinate overview">
          <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-1 text-[10px] font-semibold text-[#485565]">Location overview · not a road map</span>
          {markers.map((marker, i) => (
            <span key={marker.key} title={marker.label} className={`absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white text-[10px] font-extrabold text-white shadow ${marker.live ? "bg-[#1D7A56]" : "bg-[#B85C14]"}`}
              style={{ left: `${12 + 76 * (spanLng === 0.001 && longitudes.every(l => l === minLng) ? 0.5 : (marker.longitude - minLng) / spanLng)}%`, top: `${88 - 76 * (spanLat === 0.001 && latitudes.every(l => l === minLat) ? 0.5 : (marker.latitude - minLat) / spanLat)}%` }}>
              {i + 1}
            </span>
          ))}
        </div>}
      <ul className="max-h-36 space-y-1.5 overflow-y-auto bg-white p-3 text-xs text-[#485565]">
        {markers.map((marker, i) => <li className="flex items-start gap-2" key={marker.key}>
          <span className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white ${marker.live ? "bg-[#1D7A56]" : "bg-[#B85C14]"}`}>{i + 1}</span>
          <span>{marker.label} · {marker.key === "local-only" ? "Only on this screen" : marker.live ? "Shared location" : "Planned place"}</span>
        </li>)}
      </ul>
    </div>
  );
}

export function TripSafetyPanel({ session, trip, memberView, onTripUpdated }: {
  session: AuthSession;
  trip: Trip;
  memberView: boolean;
  onTripUpdated: (updated: Trip) => void;
}) {
  const [state, setState] = useState<SafetyData | null>(null);
  const [notice, setNotice] = useState("");
  const [notify, setNotify] = useState(false);
  const [newCheckIns, setNewCheckIns] = useState(0);
  const knownCheckIns = useRef<Set<string> | null>(null);
  const refreshSequence = useRef(0);
  const previousCheckInCount = useRef(0);
  const [checkGuardians, setCheckGuardians] = useState<string[]>([]);
  const [serverError, setServerError] = useState("");
  const [stopFailed, setStopFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [members, setMembers] = useState(false);
  const [guardians, setGuardians] = useState<string[]>([]);
  const [autoArrival, setAutoArrival] = useState(false);
  const [duration, setDuration] = useState(60);
  const [current, setCurrent] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);
  const [kind, setKind] = useState<CheckInKind>("arrived");
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const [nextKey, setNextKey] = useState("");
  const [estimate, setEstimate] = useState<RouteEstimate | null>(null);
  const watchId = useRef<number | null>(null);
  const run = useRef(0);
  const localConsent = useRef(false);
  const sendTime = useRef(0);
  const automaticSent = useRef(new Set<string>());
  const nextRef = useRef<Waypoint | null>(null);
  const autoArrivalRef = useRef(false);
  const consentExpiry = useRef(0);
  const waypoints = useMemo(() => plannedPoints(trip), [trip]);
  const next = waypoints.find(w => w.key === nextKey) ?? waypoints[0] ?? null;

  useEffect(() => { nextRef.current = next; autoArrivalRef.current = autoArrival; }, [next, autoArrival]);
  useEffect(() => {
    if (!state || document.hidden) return;
    const currentIds = new Set(state.checkIns.map(check => check.id));
    if (knownCheckIns.current) {
      const count = state.checkIns.filter(check => check.userSub !== session.sub && !knownCheckIns.current?.has(check.id)).length;
      if (count) {
        previousCheckInCount.current += count;
        setNewCheckIns(previousCheckInCount.current);
        if (notify && typeof Notification !== "undefined" && Notification.permission === "granted") {
          try { new Notification("Jaau Kya?", { body: "A new trip check-in is available." }); } catch { /* Browser may not support notifications without a service worker. */ }
        }
      }
    }
    knownCheckIns.current = currentIds;
  }, [state, notify, session.sub]);

  async function requestNotifications() {
    if (typeof Notification === "undefined") return setNotice("Browser notifications are unavailable here.");
    try {
      const permission = await Notification.requestPermission();
      setNotify(permission === "granted");
      setNotice(permission === "granted" ? "Check-in alerts are enabled while this screen is open." : "Notification permission was not granted.");
    } catch { setNotice("Browser notifications are unavailable here."); }
  }

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const seq = ++refreshSequence.current;
    try {
      const result = await safetyRequest<SafetyData>(session, trip.id, "", "GET", undefined, signal);
      if (!signal?.aborted && seq === refreshSequence.current) {
        setState(result);
        setServerError("");
      }
    } catch (error) {
      if (!signal?.aborted && seq === refreshSequence.current) {
        setState(null); // do not retain no-longer-authorized locations
        setServerError(toConsumerErrorMessage(error));
      }
    }
  }, [session, trip.id]);

  const clearLocal = useCallback(() => {
    run.current += 1;
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setCurrent(null);
    setLocating(false);
    setTracking(false);
    setBusy(false);
  }, []);

  const stop = useCallback(async (reason?: string) => {
    clearLocal();
    localConsent.current = false;
    setBusy(true);
    try {
      await safetyRequest<{ sharing: Sharing }>(session, trip.id, "", "PUT", { enabled: false });
      setStopFailed(false);
      setNotice(reason || "Location sharing stopped.");
      await refresh();
    } catch {
      setStopFailed(true);
      setNotice("Updates stopped on this device. Unable to remove the last shared location immediately; try Stop sharing again. It expires automatically.");
    } finally {
      setBusy(false);
    }
  }, [clearLocal, session, trip.id, refresh]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh(controller.signal);
      if (localConsent.current && Date.now() >= consentExpiry.current) void stop("Your location sharing session has ended.");
    }, 15_000);
    function visibility() {
      if (document.hidden) {
        if (localConsent.current) void stop("Sharing paused when you left this screen.");
        else clearLocal();
      } else void refresh(controller.signal);
    }
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      run.current += 1;
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      refreshSequence.current++;
      if (localConsent.current) {
        localConsent.current = false;
        void safetyRequest(session, trip.id, "", "PUT", { enabled: false }).catch(() => {});
      }
    };
  }, [session, trip.id, refresh, stop, clearLocal]);

  useEffect(() => {
    if (tracking && (!state || !state.sharing.enabled)) {
      if (localConsent.current) void stop("Sharing stopped because your access or consent changed.");
      else clearLocal();
    }
  }, [state, tracking, stop, clearLocal]);

  async function updateFix(position: GeolocationPosition, id: number) {
    if (run.current !== id || document.hidden || Date.now() - sendTime.current < 15_000) return;
    const fix = currentFix(position);
    if (!fix) return;
    sendTime.current = Date.now();
    try {
      await safetyRequest(session, trip.id, "/location", "POST", fix);
      if (run.current !== id) return;
      setCurrent(fix);
      const waypoint = nextRef.current;
      if (autoArrivalRef.current && waypoint && fix.accuracyMeters <= 75 &&
          distanceBetween(fix, waypoint) <= 150 && !automaticSent.current.has(waypoint.key)) {
        automaticSent.current.add(waypoint.key);
        try {
          await safetyRequest(session, trip.id, "/check-ins", "POST", {
            kind: "arrived", message: `Near ${waypoint.title} (automatic GPS check-in; approximate).`, waypointTitle: waypoint.title, guardianSubs: guardians,
          });
        } catch { setNotice("Could not send automatic check-in. You can send it manually."); }
      }
      await refresh();
    } catch {
      if (run.current === id) await stop("Could not update your location. Sharing has stopped on this device.");
    }
  }

  async function locatePrivately() {
    if (tracking || busy || locating || !state?.isMember) return;
    if (!navigator.geolocation) return setNotice("Location access is unavailable on this device.");
    const id = ++run.current;
    setLocating(true);
    setNotice("");
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 }),
      );
      if (run.current !== id || document.hidden) return;
      const fix = currentFix(position);
      if (!fix) throw new Error("Location unavailable");
      setCurrent(fix);
      setNotice("Your private position is shown on this screen. It was not published to other people.");
    } catch {
      if (run.current === id) setNotice("Could not get a current position. Check location permissions.");
    } finally {
      if (run.current === id) setLocating(false);
    }
  }

  async function start() {
    if (busy || !state?.isMember || (!members && !guardians.length)) return;
    if (!navigator.geolocation) return setNotice("Location access is unavailable on this device.");
    const id = ++run.current;
    setNotice("");
    setBusy(true);
    try {
      // Ask permission before setting a server-side grant, never in the background.
      const first = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 }),
      );
      if (run.current !== id || document.hidden) return;
      if (!currentFix(first)) throw new Error("Location fix unavailable");
      consentExpiry.current = Date.now() + duration * 60_000;
      localConsent.current = true;
      const response = await safetyRequest<{ sharing: Sharing }>(session, trip.id, "", "PUT", {
        enabled: true, shareWithMembers: members, guardianSubs: guardians, durationMinutes: duration,
      });
      if (run.current !== id || document.hidden) {
        await safetyRequest(session, trip.id, "", "PUT", { enabled: false }).catch(() => {});
        return;
      }
      consentExpiry.current = response.sharing.expiresAt ? Date.parse(response.sharing.expiresAt) : Date.now() + duration * 60_000;
      sendTime.current = 0;
      automaticSent.current.clear();
      setState(previous => previous ? { ...previous, sharing: response.sharing } : previous);
      setTracking(true);
      await updateFix(first, id);
      if (run.current !== id) return;
      watchId.current = navigator.geolocation.watchPosition(
        fix => void updateFix(fix, id),
        () => { if (run.current === id) void stop("Location permission or signal was lost."); },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
      );
    } catch {
      if (run.current === id) {
        if (localConsent.current) await stop("Could not start sharing. Check your permissions and connection.");
        else setNotice("Could not get your location. Check your browser permission or send a manual check-in instead.");
      }
    } finally {
      if (run.current === id) setBusy(false);
    }
  }

  async function sendCheckIn(event: FormEvent) {
    event.preventDefault();
    if (checking || !state?.isMember) return;
    const text = message.trim() || (kind === "arrived" && next ? `Reached ${next.title}.` :
      kind === "hotel_checkin" ? "Checked in at my stay." : kind === "departed" ? "On my way." : "");
    if (!text) return;
    setChecking(true);
    setNotice("");
    try {
      await safetyRequest(session, trip.id, "/check-ins", "POST", {
        kind, message: text, ...(next && kind === "arrived" ? { waypointTitle: next.title } : {}),
        guardianSubs: checkGuardians,
      });
      setMessage("");
      setNotice("Check-in sent.");
      if (kind === "arrived" && next) {
        const following = waypoints[waypoints.findIndex(item => item.key === next.key) + 1];
        if (following) setNextKey(following.key);
      }
      await refresh();
    } catch (error) { setNotice(toConsumerErrorMessage(error)); }
    finally { setChecking(false); }
  }

  // Ignore expired coordinates locally even when the browser is temporarily offline.
  const visibleLocations = (state?.locations ?? []).filter(location =>
    validPoint(location) && Date.parse(location.expiresAt) > Date.now(),
  );
  const myLocation = current ?? visibleLocations.find(l => l.userSub === session.sub) ?? null;
  const originKey = myLocation ? `${myLocation.latitude.toFixed(4)},${myLocation.longitude.toFixed(4)}` : "";
  const destinationKey = next ? `${next.latitude},${next.longitude}` : "";
  useEffect(() => {
    setEstimate(null);
    if (!memberView || !originKey || !destinationKey) return;
    const [a, b] = originKey.split(",").map(Number), [c, d] = destinationKey.split(",").map(Number);
    const origin = { latitude: a, longitude: b }, destination = { latitude: c, longitude: d };
    if (!validPoint(origin) || !validPoint(destination)) return;
    const controller = new AbortController();
    // Coordinate estimates remain useful even when route service is unavailable; ETA is not guessed.
    setEstimate({ distanceMeters: distanceBetween(origin, destination), source: "straight-line" });
    void safetyRequest<RouteEstimate>(session, trip.id, "/route", "POST", { origin, destination }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setEstimate(result); })
      .catch(() => {});
    return () => controller.abort();
  }, [session, trip.id, memberView, originKey, destinationKey]);

  const markers: MapMarker[] = [
    ...(current && !tracking ? [{ ...current, key: "local-only", label: "You (private)", live: true }] : []),
    ...visibleLocations.filter(l => !(current && !tracking && l.userSub === session.sub)).map((l: LivePoint) => ({ ...l, key: `live-${l.userSub}`, label: l.userSub === session.sub ? "You" : l.displayName, live: true })),
    ...(next ? [{ ...next, label: next.title }] : []),
    ...waypoints.filter(p => p.key !== next?.key).map(p => ({ ...p, label: p.title })),
  ].slice(0, 20);

  return <section id="trip-map" aria-labelledby="trip-map-title" className="mt-5 space-y-4 rounded-[28px] bg-white p-4 shadow-xs">
    <header className="flex items-center justify-between gap-2">
      <div>
        <h2 id="trip-map-title" className="text-lg font-extrabold text-[#141923]">Your journey</h2>
        <p className="text-xs text-[#6B7280]">Planned stops, shared locations and check-ins.</p>
      </div>
      <button type="button" aria-label="Refresh shared locations" className={paleButton} onClick={() => void refresh()}><RefreshCw className="h-4 w-4" /></button>
    </header>
    <TripMap session={session} tripId={trip.id} markers={markers} />
    {visibleLocations.length > 0 && <ul className="space-y-2 text-xs">
      {visibleLocations.map(l => <li key={l.userSub} className="flex justify-between gap-2 rounded-xl bg-[#EAF6F0] p-2.5">
        <span className="font-bold text-[#1D7A56]">{l.userSub === session.sub ? "You" : l.displayName}</span>
        <span className="text-[#485565]">{new Date(l.observedAt).toLocaleString()}{l.accuracyMeters ? ` · ±${Math.round(l.accuracyMeters)} m` : ""}</span>
      </li>)}
    </ul>}
    {waypoints.length > 0 && <div className="rounded-[20px] bg-[#FAF8F5] p-3">
      <label className="text-xs font-bold text-[#485565]">Next stop
        <select className={`mt-1 ${input}`} value={next?.key ?? ""} onChange={e => setNextKey(e.target.value)}>
          {waypoints.map(w => <option key={w.key} value={w.key}>{w.title} · {w.detail}</option>)}
        </select>
      </label>
      {next && <div className="mt-2 flex flex-wrap items-center gap-2">
        {estimate && <span className="rounded-full bg-[#EAF4F4] px-3 py-1.5 text-xs font-bold text-[#141923]">{formatDistance(estimate.distanceMeters)} {estimate.source === "straight-line" ? "straight-line" : "by road"}{estimate.durationSeconds !== undefined && estimate.source !== "straight-line" ? ` · about ${formatDuration(estimate.durationSeconds)}` : ""}</span>}
        <a className="inline-flex items-center gap-1 text-xs font-bold text-[#9F4B19] underline" href={`https://maps.google.com/?q=${next.latitude},${next.longitude}`} target="_blank" rel="noreferrer noopener"><Navigation className="h-3.5 w-3.5" /> Open planned stop in maps</a>
      </div>}
      <p className="mt-2 text-[11px] text-[#6B7280]">Estimates may change with conditions. A shared location is not a safety guarantee.</p>
    </div>}
    {memberView && state?.isMember && !tracking && <div className="space-y-2 rounded-xl bg-[#EAF4F4] p-3 text-xs">
      <p className="text-[#485565]">Locate yourself for the map and route estimate. Your position is sent to the mapping service, not published to other members or dear ones.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy || locating} onClick={() => void locatePrivately()}><LocateFixed className="h-4 w-4" /> {locating ? "Locating…" : current ? "Refresh my private location" : "Locate me privately"}</button>
        {(current || locating) && <button type="button" className={paleButton} onClick={() => { run.current++; setCurrent(null); setLocating(false); }}>Clear</button>}
      </div>
    </div>}
    {memberView && state?.isOwner && <WaypointPicker session={session} trip={trip} onTripUpdated={onTripUpdated} />}
    {memberView && stopFailed && <button type="button" disabled={busy} className="min-h-10 rounded-full bg-[#993A30] px-4 py-2 text-xs font-bold text-white" onClick={() => void stop()}>Retry stop sharing</button>}
    {memberView && state?.isMember && <div className="space-y-3 border-t border-[#EFECE6] pt-3">
      <div className="flex items-center gap-2">
        <LocateFixed className="h-4 w-4 text-[#1D7A56]" aria-hidden="true" />
        <h3 className="font-extrabold text-[#141923]">Share my location</h3>
      </div>
      {tracking || state.sharing.enabled || busy && localConsent.current ? <div className="space-y-2">
        <p className="text-xs text-[#485565]">{tracking ? "Sharing from this screen. Leave this screen to stop." : "A location sharing session is recorded. Stop it before starting another."}</p>
        <button type="button" disabled={busy} className="min-h-10 rounded-full bg-[#993A30] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50" onClick={() => void stop()}>Stop sharing</button>
      </div> : <>
        <p className="text-xs text-[#485565]">Off until you choose who can see your location and start sharing. It pauses when you leave this screen or the app goes into the background.</p>
        <fieldset disabled={busy} className="space-y-2 text-xs">
          <legend className="mb-1 font-extrabold text-[#141923]">Share with</legend>
          <label className="flex items-center gap-2"><input type="checkbox" checked={members} onChange={e => setMembers(e.target.checked)} /> Current trip members</label>
          {(state.availableGuardians ?? []).map(guardian => <label key={guardian.userSub} className="flex items-center gap-2">
            <input type="checkbox" checked={guardians.includes(guardian.userSub)} onChange={e => setGuardians(old => e.target.checked ? [...old, guardian.userSub] : old.filter(id => id !== guardian.userSub))} /> {guardian.displayName} (dear one)
          </label>)}
          <label className="flex items-center gap-2"><Clock className="h-4 w-4" /> End after <select className="rounded-lg bg-[#FAF8F5] p-2 font-semibold" value={duration} onChange={e => setDuration(Number(e.target.value))}>
            <option value={30}>30 minutes</option><option value={60}>1 hour</option><option value={120}>2 hours</option>
          </select></label>
          <label className="flex items-start gap-2"><input className="mt-0.5" type="checkbox" checked={autoArrival} onChange={e => setAutoArrival(e.target.checked)} /> Send an approximate automatic arrival check-in to trip members and the selected dear ones when near the next stop, only while sharing is on.</label>
        </fieldset>
        <button type="button" className={button} disabled={busy || locating || (!members && !guardians.length)} onClick={() => void start()}><LocateFixed className="h-4 w-4" /> {busy ? "Starting…" : "Start sharing"}</button>
        {busy && <button type="button" className={paleButton} onClick={() => void stop("Location sharing cancelled.")}>Cancel</button>}
      </>}
      <form className="space-y-2 rounded-[20px] bg-[#FAF8F5] p-3" onSubmit={sendCheckIn}>
        <h3 className="text-sm font-bold text-[#141923]">Send a check-in</h3>
        <p className="text-xs text-[#6B7280]">Current trip members receive check-ins. Choose any dear ones to receive this check-in too. The note does not include GPS coordinates.</p>
        <select aria-label="Type of check-in" className={input} value={kind} onChange={e => setKind(e.target.value as CheckInKind)}>
          <option value="arrived">Reached a stop</option><option value="departed">On my way</option><option value="hotel_checkin">Checked in to stay</option><option value="custom">Other update</option>
        </select>
        {(state.availableGuardians ?? []).length > 0 && <fieldset className="space-y-1 text-xs">
          <legend className="font-bold text-[#485565]">Also send this check-in to</legend>
          {(state.availableGuardians ?? []).map(guardian => <label className="flex items-center gap-2" key={guardian.userSub}>
            <input type="checkbox" checked={checkGuardians.includes(guardian.userSub)} onChange={e => setCheckGuardians(old => e.target.checked ? [...old, guardian.userSub] : old.filter(id => id !== guardian.userSub))} /> {guardian.displayName}
          </label>)}
        </fieldset>}
        {kind === "arrived" && next && myLocation && distanceBetween(myLocation, next) <= 150 && <p className="rounded-xl bg-[#EAF6F0] p-2 text-xs text-[#1D7A56]">You appear to be near {next.title}. Confirm with a check-in when you are ready.</p>}
        <textarea aria-label="Check-in note" className={input} rows={2} maxLength={200} placeholder="Add a short note…" value={message} onChange={e => setMessage(e.target.value)} />
        <button className={button} type="submit" disabled={checking || (!message.trim() && (kind === "custom" || (kind === "arrived" && !next)))}>{checking ? "Sending…" : "Send check-in"}</button>
      </form>
    </div>}
    {!memberView && <p className="flex items-center gap-2 text-xs text-[#485565]"><ShieldCheck className="h-4 w-4 shrink-0 text-[#1D7A56]" /> Only details shared with you will appear here.</p>}
    {(state?.checkIns ?? []).length > 0 && <div className="space-y-2">
      <h3 className="text-sm font-bold text-[#141923]">Recent check-ins {newCheckIns > 0 && <button className="ml-2 rounded-full bg-[#EAF6F0] px-2 py-1 text-xs text-[#1D7A56]" onClick={() => { previousCheckInCount.current = 0; setNewCheckIns(0); }}>{newCheckIns} new · clear</button>}</h3>
      {state!.checkIns.slice(0, 8).map(check => <div key={check.id} className="rounded-xl bg-[#EAF4F4] p-3 text-xs">
        <p className="font-bold">{check.displayName} · {new Date(check.createdAt).toLocaleString()}</p><p className="mt-1 text-[#485565]">{check.message}</p>
      </div>)}
    </div>}
    {state && <button type="button" className="text-xs font-bold text-[#9F4B19] underline" onClick={() => notify ? setNotify(false) : void requestNotifications()}>{notify ? "Turn off check-in alerts" : "Notify me of check-ins while open"}</button>}
    {notice && <p role="status" className="rounded-xl bg-[#FFF4EA] p-2.5 text-xs font-medium text-[#854A14]">{notice}</p>}
    {serverError && <p role="alert" className="text-xs text-[#993A30]">Shared updates unavailable. {serverError}</p>}
  </section>;
}

function WaypointPicker({ session, trip, onTripUpdated }: { session: AuthSession; trip: Trip; onTripUpdated: (updated: Trip) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Spot[]>([]);
  const [selected, setSelected] = useState<Spot | null>(null);
  const [category, setCategory] = useState<NonNullable<Stop["category"]>>("sightseeing");
  const [day, setDay] = useState(1);
  const [time, setTime] = useState("10:00");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) return;
    setLoading(true); setNotice(""); setSelected(null); setResults([]);
    try {
      const result = await searchPlaces(session, { query: query.trim(), regionCode: trip.regionCode });
      const located = result.spots.filter(spot => spot.coordinates && validPoint({ latitude: spot.coordinates.lat, longitude: spot.coordinates.lng }));
      setResults(located);
      if (!located.length) setNotice("No matching place with map coordinates. Try a more specific name or nearby town.");
    } catch (error) { setNotice(toConsumerErrorMessage(error)); }
    finally { setLoading(false); }
  }

  async function add() {
    if (!selected?.coordinates || saving || !Number.isInteger(day) || day < 1 || day > 365 || !/^\d{2}:\d{2}$/.test(time)) return;
    setSaving(true); setNotice("");
    try {
      const plan = activePlan(trip);
      const stop: Stop = {
        title: selected.name, day, time, category,
        latitude: selected.coordinates.lat, longitude: selected.coordinates.lng,
      };
      const itinerary = [...plan.itinerary, stop];
      const options = trip.options.map((option, index) => index === trip.selected ? {
        ...option, itinerary, ...(category === "stay" && !option.stay ? { stay: selected.name } : {}),
      } : option);
      const updated = await saveTripWaypoints(session, { ...trip, options });
      onTripUpdated(updated); setSelected(null); setResults([]); setQuery(""); setOpen(false);
    } catch (error) {
      setNotice(error instanceof ApiClientError && error.statusCode === 409 ? "The trip changed. Refresh the page, then try adding the stop again." : toConsumerErrorMessage(error));
    } finally { setSaving(false); }
  }

  return <div className="space-y-2">
    <button type="button" className={paleButton} onClick={() => setOpen(v => !v)} aria-expanded={open}><Plus className="h-4 w-4" /> {open ? "Close place picker" : "Add hotel or checkpoint"}</button>
    {open && <div className="space-y-2 rounded-[20px] border border-[#DEEBE7] p-3">
      <form className="flex gap-2" onSubmit={search}><input className={input} aria-label="Find a place" placeholder="Find a hotel, landmark…" value={query} maxLength={200} onChange={e => setQuery(e.target.value)} /><button className={button} disabled={loading || !query.trim()}>{loading ? "Finding…" : "Search"}</button></form>
      {results.map(spot => <button key={spot.id} type="button" className={`w-full rounded-xl border p-2.5 text-left text-xs ${selected?.id === spot.id ? "border-[#1D7A56] bg-[#EAF6F0]" : "border-[#EFECE6]"}`} onClick={() => {
        setSelected(spot); setCategory(spot.category === "hotel" ? "stay" : spot.category === "restaurant" || spot.category === "cafe" ? "food" : "sightseeing");
      }}>
        <span className="block font-extrabold">{spot.name}</span><span className="text-[#6B7280]">{spot.address || spot.city}</span>
      </button>)}
      {selected?.coordinates && <>
        <TripMap session={session} tripId={trip.id} markers={[{ key: selected.id, latitude: selected.coordinates.lat, longitude: selected.coordinates.lng, label: selected.name }]} />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-bold">Day<input className={input} type="number" min={1} max={365} value={day} onChange={e => setDay(Number(e.target.value))} /></label>
          <label className="text-xs font-bold">Time<input className={input} type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
        </div>
        <label className="block text-xs font-bold">Stop type
          <select className={input} value={category} onChange={e => setCategory(e.target.value as NonNullable<Stop["category"]>)}>
            <option value="stay">Hotel / stay</option><option value="sightseeing">Sightseeing</option><option value="travel">Travel / checkpoint</option><option value="food">Food stop</option><option value="buffer">Rest stop</option>
          </select>
        </label>
        <button type="button" className={button} disabled={saving || !time || day < 1 || day > 365} onClick={() => void add()}>{saving ? "Saving…" : "Save to itinerary"}</button>
      </>}
      {notice && <p role="status" className="text-xs text-[#993A30]">{notice}</p>}
    </div>}
  </div>;
}
