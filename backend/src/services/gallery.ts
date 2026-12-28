import type { CommunityThread, CreateThreadRequest, UserProfile } from "@jaaukya/shared";
import type { CommunityHandlerRepo } from "../handlers/community.js";
import type { ProfileRepositoryPort } from "../lib/dynamo.js";
import { HttpError } from "../lib/http.js";
import { isVerifiedContact } from "../lib/identity.js";

type Directory = Partial<Pick<ProfileRepositoryPort, "circleStore" | "getProfile" | "listCircleConnections">>;

// Keep the original recipients on a post and recheck access on every request.
// A new connection cannot see old photos, and a removed connection loses access.
export function galleryAccess(repo: Directory, viewer: string) {
  const exclusions = new Map<string,Promise<boolean>>();
  function blocked(author:string) {
    if(!exclusions.has(author)) exclusions.set(author,repo.circleStore?.blocked(viewer,author)??Promise.resolve(false));
    return exclusions.get(author)!;
  }
  const profiles = new Map<string, Promise<UserProfile | null>>();
  function profile(sub: string) {
    if (!profiles.has(sub)) profiles.set(sub, repo.getProfile?.(sub) ?? Promise.resolve(null));
    return profiles.get(sub)!;
  }
  const connections = new Map<string, Promise<boolean>>();
  async function linked(author: string) {
    const contacts = await repo.listCircleConnections?.(author);
    const current = await profile(viewer);
    return contacts?.some(c => c.ownerSub === author && c.relation === "friend" && c.status === "active" &&
      c.contactSub === viewer && current?.userSub === viewer && isVerifiedContact(current, c.email)) ?? false;
  }
  async function canRead(thread: CommunityThread) {
    if (thread.authorSub === viewer) return true;
    if (await blocked(thread.authorSub)) return false;
    if ((thread.visibility ?? "public") === "public") return true;
    if (!["friends", "close_friends"].includes(thread.visibility!) ||
        !thread.audienceSubs?.includes(viewer)) return false;
    if (!connections.has(thread.authorSub)) connections.set(thread.authorSub, linked(thread.authorSub));
    return connections.get(thread.authorSub)!;
  }
  return { canRead, profile, blocked };
}

export function presentThread(thread: CommunityThread) {
  const { audienceSubs, taggedSubs, ...visible } = thread;
  return visible;
}

export async function galleryMetadata(
  body: Pick<CreateThreadRequest, "visibility" | "audienceSubs" | "taggedSubs" | "tripId">,
  author: string,
  repo: CommunityHandlerRepo
): Promise<Partial<CommunityThread>> {
  const visibility = body.visibility ?? "public";
  const restricted = visibility === "friends" || visibility === "close_friends";
  const taggedSubs = [...new Set(body.taggedSubs ?? [])];
  const selected = [...new Set(body.audienceSubs ?? [])];
  const result: Partial<CommunityThread> = {
    visibility,
    taggedSubs: taggedSubs.length ? taggedSubs : undefined,
    taggedNames: [],
  };
  if (restricted || taggedSubs.length) {
    const contacts = await repo.listCircleConnections?.(author) ?? [];
    const linked = contacts.filter(c => c.ownerSub === author && c.relation === "friend" && c.contactSub && c.status === "active");
    const audience = visibility === "friends" && !selected.length
      ? [...new Set(linked.map(c => c.contactSub!))]
      : visibility === "close_friends" && !selected.length
        ? [...new Set(linked.filter(c => c.closeFriend).map(c => c.contactSub!))]
        : restricted ? selected : [];
    if (restricted && (!audience.length || audience.length > 100)) {
      throw new HttpError(
        400,
        "INVALID_AUDIENCE",
        visibility === "close_friends"
          ? "Mark at least one friend as a Close friend in Connect first."
          : "Select between 1 and 100 linked friends."
      );
    }
    const names = new Map<string, string>();
    await Promise.all([...new Set([...audience, ...taggedSubs])].map(async sub => {
      const current = await repo.getProfile?.(sub);
      if (current?.userSub !== sub ||
          !linked.some(c => c.contactSub === sub && isVerifiedContact(current, c.email))) {
        throw new HttpError(403, "CONTACT_REQUIRED", "Choose verified connections from your circle.");
      }
      names.set(sub, current.displayName);
    }));
    if (restricted) result.audienceSubs = audience;
    if (taggedSubs.length) result.taggedNames = taggedSubs.map(sub => names.get(sub)!);
  }
  if (body.tripId) {
    const member = await repo.getMemberGrant?.(body.tripId, author);
    const trip = member && await repo.getTrip?.(body.tripId);
    const plan = trip?.options[trip.selected];
    if (!trip || !plan) throw new HttpError(403, "TRIP_REQUIRED", "Choose a trip you belong to.");
    // Store only the shared snapshot. Never include IDs, dates, lodging, costs or the party.
    if (!repo.getOrCreateAlbumId) throw new HttpError(503, "ALBUM_UNAVAILABLE", "Album unavailable.");
    result.albumId = await repo.getOrCreateAlbumId(body.tripId);
    result.tripHighlight = true;
    result.tripSummary = {
      destination: trip.destination.slice(0, 120),
      nights: plan.nights,
      stops: plan.itinerary.filter(s => s.category === "food" || s.category === "sightseeing")
        .slice(0, 12).map(({ day, title }) => ({ day, title })),
    };
  }
  return result;
}


export function threadModerationText(thread: Pick<CommunityThread,
  "title" | "body" | "spotName" | "tags" | "taggedNames" | "tripSummary">) {
  return [
    thread.title, thread.body, thread.spotName, thread.tags.join(" "), thread.taggedNames?.join(" "),
    thread.tripSummary?.destination, thread.tripSummary?.stops.map(s => s.title).join("\n"),
  ].filter(Boolean).join("\n");
}
