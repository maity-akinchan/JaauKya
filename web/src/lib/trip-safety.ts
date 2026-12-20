import type { Trip } from "@jaaukya/shared";
import { apiFetch } from "@/lib/api";
import type { AuthSession } from "@/lib/auth";

export type Point = { latitude: number; longitude: number };
export type LivePoint = Point & {
  userSub: string;
  displayName: string;
  accuracyMeters?: number;
  observedAt: string;
  expiresAt: string;
};
export type CheckInKind = "departed" | "arrived" | "hotel_checkin" | "custom";
export type TripCheckIn = {
  id: string;
  userSub: string;
  displayName: string;
  kind: CheckInKind;
  message: string;
  waypointTitle?: string;
  createdAt: string;
};
export type Sharing = {
  enabled: boolean;
  shareWithMembers: boolean;
  guardianSubs: string[];
  expiresAt?: string;
};
export type SafetyData = {
  isMember: boolean;
  isOwner: boolean;
  availableGuardians?: { userSub: string; displayName: string }[];
  locations: LivePoint[];
  sharing: Sharing;
  checkIns: TripCheckIn[];
};
export type RouteEstimate = {
  distanceMeters: number;
  durationSeconds?: number;
  source: "aws-location" | "straight-line";
};

export async function safetyRequest<T>(
  session: AuthSession,
  tripId: string,
  suffix = "",
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const result = await apiFetch(session, `/v1/trips/${encodeURIComponent(tripId)}/safety${suffix}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal,
  });
  return result.json() as Promise<T>;
}

export async function saveTripWaypoints(session: AuthSession, trip: Trip): Promise<Trip> {
  const result = await apiFetch(session, `/v1/trips/${encodeURIComponent(trip.id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trip, expectedRevision: trip.revision }),
  });
  const { trip: updated } = await result.json() as { trip: Trip };
  return updated;
}

export function validPoint(point: Point): boolean {
  return Number.isFinite(point.latitude) && Math.abs(point.latitude) <= 90 &&
    Number.isFinite(point.longitude) && Math.abs(point.longitude) <= 180;
}

export function distanceBetween(a: Point, b: Point): number {
  const radians = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * radians;
  const dLng = (b.longitude - a.longitude) * radians;
  const angle = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) *
    Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(angle)));
}

export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
