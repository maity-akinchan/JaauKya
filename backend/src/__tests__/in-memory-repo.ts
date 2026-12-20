import {
  type AdminAuditEntry,
  type CircleConnection,
  type CommunityComment,
  type CommunityThread,
  type ContentReport,
  type ContentStatus,
  type EnrichPlaceResponse,
  type Feedback,
  type RegionPosterOverride,
  type Spot,
  type SpotCategory,
  type Trip,
  type UserProfile,
  type Version,
} from "@jaaukya/shared";
import {
  findSeededSpot,
  findSeededThread,
  type ConversationTurn,
  type FullRepositoryPort,
  type MemberGrant,
  type ParentGrant,
  type StoredMediaRecord,
  type StoredQuickUpdate,
  type StoredReminder,
  type TripMessage,
} from "../lib/dynamo.js";
import { assertValidRegionCode, HttpError } from "../lib/http.js";

export class InMemoryJaauKyaRepository implements FullRepositoryPort {
  trips = new Map<string, Trip>();
  members = new Map<string, MemberGrant>();
  parents = new Map<string, ParentGrant>();
  versions = new Map<string, Version[]>();
  updates = new Map<string, StoredQuickUpdate[]>();
  reminders = new Map<string, StoredReminder>();

  profiles = new Map<string, UserProfile>();
  circle = new Map<string, CircleConnection>();
  spots = new Map<string, Spot>();
  spotRatings = new Map<string, number>(); // `${spotId}#${userSub}` -> rating
  spotHighlights = new Set<string>(); // `${spotId}#${userSub}`
  threads = new Map<string, CommunityThread>();
  comments = new Map<string, CommunityComment[]>();
  media = new Map<string, StoredMediaRecord>();
  reports = new Map<string, ContentReport>();
  audits: AdminAuditEntry[] = [];

  // ---- v1 Trip Methods ----

  async getTrip(tripId: string): Promise<Trip | null> {
    return this.trips.get(tripId) ?? null;
  }

  async listTravelerTripIds(userSub: string): Promise<string[]> {
    return [...this.members.values()].filter((m) => m.userSub === userSub).map((m) => m.tripId);
  }

  async listParentGrants(parentSub: string): Promise<ParentGrant[]> {
    return [...this.parents.values()].filter((p) => p.parentSub === parentSub && !p.revoked);
  }

  async getMemberGrant(tripId: string, userSub: string): Promise<MemberGrant | null> {
    return this.members.get(`${tripId}#${userSub}`) ?? null;
  }

  async getParentGrant(tripId: string, parentSub: string): Promise<ParentGrant | null> {
    return this.parents.get(`${tripId}#${parentSub}`) ?? null;
  }

  async createTrip(trip: Trip, owner: MemberGrant): Promise<Trip> {
    const initial = { ...trip, revision: 1 };
    this.trips.set(initial.id, initial);
    this.members.set(`${initial.id}#${owner.userSub}`, owner);
    return initial;
  }

  async saveTripOptimistic(trip: Trip, expectedRevision: number): Promise<Trip> {
    const existing = this.trips.get(trip.id);
    if (!existing || existing.revision !== expectedRevision) {
      throw new HttpError(409, "REVISION_CONFLICT", "Stale revision");
    }
    const next = { ...trip, revision: expectedRevision + 1 };
    this.trips.set(trip.id, next);
    return next;
  }

  async deleteTrip(tripId: string): Promise<void> {
    this.trips.delete(tripId);
  }

  async putMemberGrant(grant: MemberGrant): Promise<void> {
    this.members.set(`${grant.tripId}#${grant.userSub}`, grant);
  }

  async putFamilyVersion(tripId: string, version: Version, parentGrant?: ParentGrant): Promise<void> {
    const list = this.versions.get(tripId) ?? [];
    this.versions.set(tripId, [...list, version]);
    if (parentGrant) {
      this.parents.set(`${tripId}#${parentGrant.parentSub}`, parentGrant);
    }
  }

  async getFamilyVersion(tripId: string, versionNumber: number): Promise<Version | null> {
    return (this.versions.get(tripId) ?? []).find((v) => v.number === versionNumber) ?? null;
  }

  async listFamilyVersions(tripId: string): Promise<Version[]> {
    return this.versions.get(tripId) ?? [];
  }

  async appendFeedback(tripId: string, versionNumber: number, feedback: Feedback): Promise<void> {
    const list = this.versions.get(tripId) ?? [];
    const target = list.find((v) => v.number === versionNumber);
    if (!target || target.revoked) throw new HttpError(403, "VERSION_REVOKED", "Revoked");
    target.feedback = [...target.feedback, feedback];
  }

  async revokeFamilyVersion(tripId: string, versionNumber: number, parentSub?: string): Promise<void> {
    const list = this.versions.get(tripId) ?? [];
    const target = list.find((v) => v.number === versionNumber);
    if (target) target.revoked = true;
    if (parentSub) {
      const grant = this.parents.get(`${tripId}#${parentSub}`);
      if (grant) {
        const latest = list.filter((v) => !v.revoked && v.recipientSub === parentSub).at(-1);
        grant.revoked = !latest;
        if (latest) grant.latestVersion = latest.number;
      }
    }
  }

  async putQuickUpdate(update: StoredQuickUpdate): Promise<void> {
    const list = this.updates.get(update.tripId) ?? [];
    this.updates.set(update.tripId, [update, ...list]);
  }

  async listQuickUpdates(tripId: string): Promise<StoredQuickUpdate[]> {
    return this.updates.get(tripId) ?? [];
  }

  async putReminder(reminder: StoredReminder): Promise<void> {
    this.reminders.set(`${reminder.tripId}#${reminder.id}`, reminder);
  }

  async getReminder(tripId: string, reminderId: string): Promise<StoredReminder | null> {
    return this.reminders.get(`${tripId}#${reminderId}`) ?? null;
  }

  // ---- v2 Profile & Circle ----

  async getProfile(userSub: string): Promise<UserProfile | null> {
    return this.profiles.get(userSub) ?? null;
  }

  async putProfile(profile: UserProfile): Promise<UserProfile> {
    const stored: UserProfile = {
      ...profile,
      email: profile.email.trim().toLowerCase(),
    };
    this.profiles.set(stored.userSub, stored);
    return stored;
  }

  async getProfileByEmail(email: string): Promise<UserProfile | null> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return null;
    for (const p of this.profiles.values()) {
      if (p.email.toLowerCase() === normalized) return p;
    }
    return null;
  }

  async listCircleConnections(ownerSub: string): Promise<CircleConnection[]> {
    return [...this.circle.values()].filter((c) => c.ownerSub === ownerSub);
  }

  async putCircleConnection(connection: CircleConnection): Promise<CircleConnection> {
    this.circle.set(`${connection.ownerSub}#${connection.connectionId}`, connection);
    return connection;
  }

  async deleteCircleConnection(ownerSub: string, connectionId: string): Promise<boolean> {
    return this.circle.delete(`${ownerSub}#${connectionId}`);
  }

  // ---- v2 Spots ----

  async listRegionSpots(regionCode: string, category?: SpotCategory): Promise<Spot[]> {
    const norm = regionCode.trim().toUpperCase();
    return [...this.spots.values()].filter(
      (s) => s.regionCode === norm && (!category || s.category === category)
    );
  }

  async getSpot(spotId: string): Promise<Spot | null> {
    return this.spots.get(spotId) ?? null;
  }

  async listCatalogEntries() {
    return [...this.spots.values()].filter(s=>s.source==="curated");
  }

  async saveCatalogSpot(spot: Spot, previous: Spot | null) {
    if ((this.spots.get(spot.id)?.catalogRevision ?? 0) !== (previous?.catalogRevision ?? 0)) {
      throw new HttpError(409,"REVISION_CONFLICT","Reload this place.");
    }
    return this.putSpot(spot);
  }

  async putSpot(spot: Spot): Promise<Spot> {
    const clone = structuredClone(spot);
    this.spots.set(clone.id, clone);
    return clone;
  }

  async materializeSpot(spot: Spot): Promise<Spot> {
    const existing = this.spots.get(spot.id);
    if (existing) return existing;
    return this.putSpot(spot);
  }

  private async ensureMaterializedSpot(spotId: string, fallbackSpot?: Spot): Promise<Spot> {
    const existing = this.spots.get(spotId);
    if (existing) return existing;

    const seeded = findSeededSpot(spotId);
    if (seeded) {
      return this.materializeSpot(seeded);
    }

    if (!fallbackSpot) {
      throw new HttpError(404, "SPOT_NOT_FOUND", `Spot not found: ${spotId}`);
    }
    if (fallbackSpot.id !== spotId) {
      throw new HttpError(
        400,
        "ID_MISMATCH",
        `Spot ID in fallback metadata (${fallbackSpot.id}) does not match ${spotId}.`
      );
    }
    const region = assertValidRegionCode(fallbackSpot.regionCode);
    const sanitized: Spot = {
      ...fallbackSpot,
      regionCode: region.code,
      ratingSum: 0,
      ratingCount: 0,
      averageRating: 0,
      highlightCount: 0,
      highlightedByUser: undefined,
      photoUrls: [],
    };
    return this.materializeSpot(sanitized);
  }

  async rateSpot(input: {
    spotId: string;
    userSub: string;
    rating: number;
    fallbackSpot?: Spot;
  }): Promise<Spot> {
    const spot = await this.ensureMaterializedSpot(input.spotId, input.fallbackSpot);

    const key = `${spot.id}#${input.userSub}`;
    const prevRating = this.spotRatings.get(key);
    const oldRating = prevRating ?? 0;
    const isNew = prevRating === undefined;

    const nextSum = Math.max(0, spot.ratingSum - oldRating + input.rating);
    const nextCount = spot.ratingCount + (isNew ? 1 : 0);
    const nextAverage = nextCount > 0 ? Number((nextSum / nextCount).toFixed(2)) : 0;

    this.spotRatings.set(key, input.rating);
    const updated: Spot = {
      ...spot,
      ratingSum: nextSum,
      ratingCount: nextCount,
      averageRating: nextAverage,
    };
    this.spots.set(spot.id, updated);
    return updated;
  }

  async toggleSpotHighlight(input: {
    spotId: string;
    userSub: string;
    fallbackSpot?: Spot;
  }): Promise<{ spot: Spot; highlighted: boolean }> {
    const spot = await this.ensureMaterializedSpot(input.spotId, input.fallbackSpot);

    const key = `${spot.id}#${input.userSub}`;
    const already = this.spotHighlights.has(key);
    const highlighted = !already;
    if (already) {
      this.spotHighlights.delete(key);
    } else {
      this.spotHighlights.add(key);
    }

    const nextCount = highlighted ? spot.highlightCount + 1 : Math.max(0, spot.highlightCount - 1);
    const updated: Spot = {
      ...spot,
      highlightCount: nextCount,
      highlightedByUser: highlighted,
    };
    this.spots.set(spot.id, updated);
    return { spot: updated, highlighted };
  }

  async listUserHighlightedSpotIds(userSub: string, spotIds: string[]): Promise<Set<string>> {
    const out = new Set<string>();
    for (const id of spotIds) {
      if (this.spotHighlights.has(`${id}#${userSub}`)) {
        out.add(id);
      }
    }
    return out;
  }

  // ---- v2 Community ----

  async listRegionThreads(regionCode: string): Promise<CommunityThread[]> {
    const norm = regionCode.trim().toUpperCase();
    return [...this.threads.values()]
      .filter((t) => t.regionCode === norm)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getThread(threadId: string): Promise<CommunityThread | null> {
    return this.threads.get(threadId) ?? null;
  }

  async putThread(thread: CommunityThread): Promise<CommunityThread> {
    const clone = structuredClone(thread);
    this.threads.set(clone.id, clone);
    return clone;
  }

  async materializeThread(thread: CommunityThread): Promise<CommunityThread> {
    const existing = this.threads.get(thread.id);
    if (existing) return existing;
    return this.putThread(thread);
  }

  async listThreadComments(threadId: string): Promise<CommunityComment[]> {
    return [...(this.comments.get(threadId) ?? [])].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt)
    );
  }

  async addThreadComment(
    comment: CommunityComment,
    fallbackThread?: CommunityThread
  ): Promise<{ comment: CommunityComment; thread: CommunityThread }> {
    let thread = this.threads.get(comment.threadId);
    if (!thread) {
      const candidate = findSeededThread(comment.threadId) ?? fallbackThread;
      if (!candidate) {
        throw new HttpError(404, "THREAD_NOT_FOUND", `Thread not found: ${comment.threadId}`);
      }
      thread = await this.materializeThread(candidate);
    }

    const storedComment = { ...comment, regionCode: thread.regionCode };
    const list = this.comments.get(thread.id) ?? [];
    this.comments.set(thread.id, [...list, storedComment]);

    const updatedThread: CommunityThread = {
      ...thread,
      commentCount: thread.commentCount + 1,
    };
    this.threads.set(thread.id, updatedThread);
    return { comment: storedComment, thread: updatedThread };
  }

  // ---- v2 Media ----

  async putMediaRecord(record: StoredMediaRecord): Promise<StoredMediaRecord> {
    this.media.set(record.mediaId, record);
    return record;
  }

  async getMediaRecord(mediaId: string): Promise<StoredMediaRecord | null> {
    return this.media.get(mediaId) ?? null;
  }

  // ---- Admin Control Portal, Reports & Audit Trail ----

  async listAllProfiles(): Promise<UserProfile[]> {
    return [...this.profiles.values()].map((p) => structuredClone(p));
  }

  async listAllTrips(): Promise<Trip[]> {
    return [...this.trips.values()].map((t) => structuredClone(t));
  }

  async listAllSpots(): Promise<Spot[]> {
    return [...this.spots.values()].map((s) => structuredClone(s));
  }

  async listAllThreads(): Promise<CommunityThread[]> {
    return [...this.threads.values()].map((t) => structuredClone(t));
  }

  async updateSpotModerationStatus(spotId: string, status: ContentStatus): Promise<Spot | null> {
    let spot = this.spots.get(spotId);
    if (!spot) {
      const seeded = findSeededSpot(spotId);
      if (!seeded) return null;
      spot = await this.materializeSpot(seeded);
    }
    const updated: Spot = { ...spot, moderationStatus: status };
    this.spots.set(spotId, updated);
    return structuredClone(updated);
  }

  async updateThreadModerationStatus(
    threadId: string,
    status: ContentStatus
  ): Promise<CommunityThread | null> {
    let thread = this.threads.get(threadId);
    if (!thread) {
      const seeded = findSeededThread(threadId);
      if (!seeded) return null;
      thread = await this.materializeThread(seeded);
    }
    const updated: CommunityThread = { ...thread, moderationStatus: status };
    this.threads.set(threadId, updated);
    return structuredClone(updated);
  }

  async putContentReport(report: ContentReport): Promise<ContentReport> {
    const clone = structuredClone(report);
    this.reports.set(clone.reportId, clone);
    return clone;
  }

  async getContentReport(reportId: string): Promise<ContentReport | null> {
    const found = this.reports.get(reportId);
    return found ? structuredClone(found) : null;
  }

  async listContentReports(): Promise<ContentReport[]> {
    return [...this.reports.values()]
      .map((r) => structuredClone(r))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateContentReport(report: ContentReport): Promise<ContentReport> {
    return this.putContentReport(report);
  }

  async putAdminAudit(entry: AdminAuditEntry): Promise<AdminAuditEntry> {
    const clone = structuredClone(entry);
    this.audits = [clone, ...this.audits];
    return clone;
  }

  private readonly messages = new Map<string, TripMessage[]>();
  private readonly conversations = new Map<string, ConversationTurn[]>();
  private readonly threadHelpful = new Set<string>();
  private readonly regionPosters = new Map<string, RegionPosterOverride>();
  private readonly enrichCache = new Map<string, EnrichPlaceResponse>();

  async recentMessages(tripId: string): Promise<TripMessage[]> {
    return structuredClone(this.messages.get(tripId) ?? []);
  }

  async postMessage(
    tripId: string,
    message: TripMessage,
    _userSub: string,
    answer?: TripMessage
  ): Promise<void> {
    const list = this.messages.get(tripId) ?? [];
    list.push(structuredClone(message));
    if (answer) list.push(structuredClone(answer));
    this.messages.set(tripId, list.slice(-60));
  }

  async listAdminAudits(limit = 100): Promise<AdminAuditEntry[]> {
    return this.audits.slice(0, limit).map((a) => structuredClone(a));
  }

  async voteOnMessagePoll(
    tripId: string,
    messageId: string,
    optionId: string,
    userSub: string
  ): Promise<TripMessage | null> {
    const list = this.messages.get(tripId) ?? [];
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx < 0) return null;
    const msg = list[idx];
    if (!msg.toolPayload || msg.toolPayload.type !== "poll") return null;
    const updated: TripMessage = {
      ...msg,
      toolPayload: {
        ...msg.toolPayload,
        options: msg.toolPayload.options.map((opt) =>
          opt.id !== optionId
            ? opt
            : {
                ...opt,
                votes: opt.votes.includes(userSub)
                  ? opt.votes.filter((v) => v !== userSub)
                  : [...opt.votes, userSub],
              }
        ),
      },
    };
    list[idx] = updated;
    this.messages.set(tripId, list);
    return structuredClone(updated);
  }

  async getConversationTurns(tripId: string, userSub: string): Promise<ConversationTurn[]> {
    return structuredClone(this.conversations.get(`${tripId}#${userSub}`) ?? []);
  }

  async appendConversationTurns(
    tripId: string,
    userSub: string,
    turns: ConversationTurn[]
  ): Promise<void> {
    const key = `${tripId}#${userSub}`;
    const merged = [...(this.conversations.get(key) ?? []), ...turns].slice(-12);
    this.conversations.set(key, structuredClone(merged));
  }

  async toggleThreadHelpful(input: {
    threadId: string;
    userSub: string;
    fallbackThread?: CommunityThread;
  }): Promise<{ thread: CommunityThread; helpful: boolean }> {
    let thread = this.threads.get(input.threadId);
    if (!thread && input.fallbackThread) {
      thread = await this.materializeThread(input.fallbackThread);
    }
    if (!thread) throw new Error("THREAD_NOT_FOUND");
    const key = `${thread.id}#${input.userSub}`;
    let helpful: boolean;
    let delta: number;
    if (this.threadHelpful.has(key)) {
      this.threadHelpful.delete(key);
      helpful = false;
      delta = -1;
    } else {
      this.threadHelpful.add(key);
      helpful = true;
      delta = 1;
    }
    const updated: CommunityThread = {
      ...thread,
      likeCount: Math.max(0, (thread.likeCount ?? 0) + delta),
    };
    this.threads.set(thread.id, updated);
    return { thread: structuredClone(updated), helpful };
  }

  async getRegionPoster(regionCode: string): Promise<RegionPosterOverride | null> {
    const found = this.regionPosters.get(regionCode);
    return found ? structuredClone(found) : null;
  }

  async listRegionPosters(): Promise<RegionPosterOverride[]> {
    return [...this.regionPosters.values()].map((p) => structuredClone(p));
  }

  async putRegionPoster(override: RegionPosterOverride): Promise<RegionPosterOverride> {
    const clone = structuredClone(override);
    this.regionPosters.set(clone.regionCode, clone);
    return clone;
  }

  async getCachedPlaceEnrichment(cacheKey: string): Promise<EnrichPlaceResponse | null> {
    const found = this.enrichCache.get(cacheKey);
    return found ? structuredClone(found) : null;
  }

  async putCachedPlaceEnrichment(
    cacheKey: string,
    response: EnrichPlaceResponse
  ): Promise<void> {
    this.enrichCache.set(cacheKey, structuredClone(response));
  }
}
