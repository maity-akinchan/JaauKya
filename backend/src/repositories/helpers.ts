import {
  SEEDED_COMMUNITY_THREADS,
  SEEDED_SPOTS,
  withoutPlanCosts,
  type CommunityThread,
  type Spot,
  type Version,
} from "@jaaukya/shared";
import { HttpError } from "../lib/http.js";
import { decodeCursor, encodeCursor } from "../lib/pagination.js";

export const padVersion = (n: number) => String(n).padStart(5, "0");

export function decodePkCursor(
  cursor: string | undefined,
  expectedPk: string
): Record<string, unknown> | undefined {
  const key = decodeCursor(cursor);
  if (!key) return undefined;
  if (key.PK !== expectedPk || typeof key.SK !== "string") {
    throw new HttpError(400, "INVALID_CURSOR", "Invalid admin pagination cursor.");
  }
  return key;
}

export { encodeCursor };

export function findSeededSpot(spotId: string): Spot | undefined {
  return SEEDED_SPOTS.find((s) => s.id === spotId);
}

export function findSeededThread(threadId: string): CommunityThread | undefined {
  return SEEDED_COMMUNITY_THREADS.find((t) => t.id === threadId);
}

export function readVersion(version: Version): Version {
  if (version.costs !== false) return version;
  return {
    ...version,
    trip: {
      ...version.trip,
      budget: 0,
      options: version.trip.options.map(withoutPlanCosts),
    },
  };
}
