export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface RouteLegEstimate {
  distanceKm: number;
  estimatedMinutes: number;
  etaLabel: string;
  basis: "estimated_road" | "location_route";
}

export interface NamedWaypoint {
  id: string;
  label: string;
  kind: "origin" | "destination" | "stay" | "stop";
  point: GeoPoint;
  mapUrl?: string;
}

export interface NextCheckpointInfo {
  waypoint: NamedWaypoint;
  distanceKm: number;
  estimatedMinutes: number;
  etaLabel: string;
  arrived: boolean;
}

const EARTH_RADIUS_KM = 6371;
const ROAD_TORTUOSITY_FACTOR = 1.32;

const AVERAGE_SPEED_KMPH: Record<string, number> = {
  walk: 4.5,
  car: 42,
  cab: 38,
  bus: 34,
  train: 58,
  default: 36,
};

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatEtaLabel(minutes: number): string {
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `~${Math.round(minutes)} min`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `~${hrs}h ${mins}m` : `~${hrs}h`;
}

/**
 * Computes a conservative road-adjusted distance & travel time estimate between two points.
 * Used as an immediate fallback when turn-by-turn routing is unavailable.
 */
export function estimateRouteLeg(
  from: GeoPoint,
  to: GeoPoint,
  mode: string = "default"
): RouteLegEstimate {
  const straightKm = haversineKm(from, to);
  const roadKm = straightKm < 0.05 ? 0 : Number((straightKm * ROAD_TORTUOSITY_FACTOR).toFixed(1));
  const speed = AVERAGE_SPEED_KMPH[mode.toLowerCase()] ?? AVERAGE_SPEED_KMPH.default;
  const estimatedMinutes = roadKm === 0 ? 0 : Math.max(1, Math.round((roadKm / speed) * 60));
  return {
    distanceKm: roadKm,
    estimatedMinutes,
    etaLabel: formatEtaLabel(estimatedMinutes),
    basis: "estimated_road",
  };
}

/**
 * Finds the next relevant checkpoint along a trip and checks whether the traveler
 * has entered its arrival radius (default 250 m).
 */
export function findNextCheckpoint(
  current: GeoPoint,
  waypoints: NamedWaypoint[],
  arrivalRadiusMeters = 250
): NextCheckpointInfo | null {
  if (waypoints.length === 0) return null;
  let best = waypoints[0];
  let bestKm = haversineKm(current, best.point);
  for (let i = 1; i < waypoints.length; i++) {
    const dist = haversineKm(current, waypoints[i].point);
    if (dist < bestKm) {
      best = waypoints[i];
      bestKm = dist;
    }
  }
  const leg = estimateRouteLeg(current, best.point);
  return {
    waypoint: best,
    distanceKm: leg.distanceKm,
    estimatedMinutes: leg.estimatedMinutes,
    etaLabel: leg.etaLabel,
    arrived: bestKm * 1000 <= arrivalRadiusMeters,
  };
}

export function googleMapsUrlFor(point: GeoPoint, label?: string): string {
  const coords = `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;
  if (label && label.trim()) {
    return `https://maps.google.com/?q=${encodeURIComponent(`${label.trim()}@${coords}`)}`;
  }
  return `https://maps.google.com/?q=${coords}`;
}
