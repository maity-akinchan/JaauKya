import type { Trip } from "@jaaukya/shared";
import type { AuthContext } from "./auth.js";
import type { TripRepositoryPort } from "./dynamo.js";
import { HttpError } from "./http.js";

export interface AuthorizedTripView {
  trip: Trip;
  proposalNumber?: number;
  memberRole?: "OWNER" | "MEMBER";
}

/**
 * Resolves either the full working trip (for members without a versionNumber)
 * or an immutable, non-revoked family proposal snapshot (for parents or owners
 * previewing a specific version). Never exposes private plan fields to parents.
 */
export async function resolveAuthorizedTripView(
  repo: Pick<TripRepositoryPort, "getMemberGrant" | "getTrip" | "getParentGrant" | "getFamilyVersion">,
  tripId: string,
  auth: AuthContext,
  versionNumber?: number,
  messages = {
    accessDenied: "Trip access denied.",
    versionNotFound: "Proposal unavailable.",
    tripNotFound: "Trip unavailable.",
  }
): Promise<AuthorizedTripView> {
  const memberGrant = await repo.getMemberGrant(tripId, auth.sub);
  if (memberGrant && !versionNumber) {
    const trip = await repo.getTrip(tripId);
    if (!trip) throw new HttpError(404, "TRIP_NOT_FOUND", messages.tripNotFound);
    return { trip, memberRole: memberGrant.role };
  }

  const parentGrant = await repo.getParentGrant(tripId, auth.sub);
  if (memberGrant?.role !== "OWNER" && (!parentGrant || parentGrant.revoked)) {
    throw new HttpError(403, "ACCESS_DENIED", messages.accessDenied);
  }

  const resolvedVersion = versionNumber ?? parentGrant?.latestVersion;
  const target = resolvedVersion ? await repo.getFamilyVersion(tripId, resolvedVersion) : null;
  if (!target || target.revoked || (memberGrant?.role !== "OWNER" && target.recipientSub !== auth.sub)) {
    throw new HttpError(404, "VERSION_NOT_FOUND", messages.versionNotFound);
  }
  return { trip: target.trip, proposalNumber: target.number, memberRole: memberGrant?.role };
}
