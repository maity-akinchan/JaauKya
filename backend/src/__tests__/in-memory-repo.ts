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
  deletedTrips = new Set<string>();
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
  quotas = new Map<string, number>();
  chatMessages = new Map<string, TripMessage & { tripId: string }>();

  // ---- v1 Trip Methods ----

  async getTrip(tripId: string): Promise<Trip | null> {
    return this.trips.get(tripId) ?? null;
  }

  async listTravelerTripIds(userSub: string): Promise<string[]> {
    return [...this.members.values()].filter((m) => m.userSub === userSub).map((m) => m.tripId);
  }

  async listTravelerTrips(userSub: string): Promise<Trip[]> {
    return [...this.members.values()]
      .filter(m => m.userSub === userSub)
      .map(m => this.trips.get(m.tripId))
      .filter((trip): trip is Trip => !!trip)
      .map(trip => structuredClone(trip));
  }

  async recentMessages(tripId: string): Promise<TripMessage[]> {
    return [...this.chatMessages.values()].filter(message => message.tripId === tripId);
  }

  async postMessage(tripId: string, message: TripMessage, _userSub: string, answer?: TripMessage): Promise<void> {
    this.chatMessages.set(`${tripId}#${message.id}`, { ...message, tripId });
    if (answer) this.chatMessages.set(`${tripId}#${answer.id}`, { ...answer, tripId });
  }

  async consumeUserQuota(input: { userSub: string; action: string; window: number; limit: number }): Promise<boolean> {
    const key = `${input.userSub}#${input.action}#${input.window}`;
    const used = this.quotas.get(key) ?? 0;
    if (used >= input.limit) return false;
    this.quotas.set(key, used + 1);
    return true;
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
    if (this.deletedTrips.has(trip.id)) throw new HttpError(409, "TRIP_ID_RESERVED", "Deleted trip IDs cannot be reused.");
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
    this.deletedTrips.add(tripId);
    this.trips.delete(tripId);
  }

  async cleanupDeletedTrip(tripId: string): Promise<void> {
    this.trips.delete(tripId);
    this.versions.delete(tripId);
    this.updates.delete(tripId);
    this.reminders.delete(tripId);
    for (const [key, grant] of this.members) if (grant.tripId === tripId) this.members.delete(key);
    for (const [key, grant] of this.parents) if (grant.tripId === tripId) this.parents.delete(key);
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

  async updateCircleLabels(ownerSub: string, id: string, labels: Pick<CircleConnection, "relation" | "closeFriend">) {
    const current = this.circle.get(ownerSub + "#" + id);
    return current ? this.putCircleConnection({ ...current, ...labels }) : null;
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

  async deleteThread(threadId: string): Promise<boolean> {
    const existing = this.threads.get(threadId);
    if (!existing) return false;
    this.threads.delete(threadId);
    this.comments.delete(threadId);
    for (const id of existing.mediaIds ?? []) {
      this.media.delete(id);
    }
    return true;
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
      commentCount: thread.commentCount + (storedComment.moderationStatus === "pending" ? 0 : 1),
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

  async listProfilesPage(cursor: string | undefined, limit: number): Promise<{ profiles: UserProfile[]; nextCursor?: string }> {
    const all = await this.listAllProfiles();
    const offset = cursor ? Number(Buffer.from(cursor, "base64url").toString("utf8")) : 0;
    const profiles = all.slice(offset, offset + limit);
    const next = offset + profiles.length;
    return { profiles, ...(next < all.length ? { nextCursor: Buffer.from(String(next)).toString("base64url") } : {}) };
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

  async listPendingChatMessages() {
    return [...this.chatMessages.values()]
      .filter(message => message.moderationStatus === "pending")
      .map(message => ({ tripId: message.tripId, message }));
  }

  async listPendingComments(): Promise<CommunityComment[]> {
    return [...this.comments.values()].flat().filter(comment => comment.moderationStatus === "pending");
  }

  async updateCommentModerationStatus(threadId: string, commentId: string, status: ContentStatus): Promise<CommunityComment | null> {
    const list = this.comments.get(threadId) ?? [];
    const index = list.findIndex(comment => comment.id === commentId);
    if (index < 0) return null;
    const updated = { ...list[index], moderationStatus: status };
    list[index] = updated;
    return updated;
  }

  async updateChatMessageModerationStatus(
    tripId: string,
    messageId: string,
    status: "active" | "pending" | "hidden" | "removed"
  ): Promise<TripMessage | null> {
    const key = `${tripId}#${messageId}`;
    const current = this.chatMessages.get(key);
    if (!current) return null;
    const updated = { ...current, moderationStatus: status };
    this.chatMessages.set(key, updated);
    return updated;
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

  async listContentReportsPage(cursor: string | undefined, limit: number): Promise<{ reports: ContentReport[]; nextCursor?: string }> {
    const all = await this.listContentReports();
    const offset = cursor ? Number(Buffer.from(cursor, "base64url").toString("utf8")) : 0;
    const reports = all.slice(offset, offset + limit);
    const next = offset + reports.length;
    return { reports, ...(next < all.length ? { nextCursor: Buffer.from(String(next)).toString("base64url") } : {}) };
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

  async listAdminAudits(limit = 100): Promise<AdminAuditEntry[]> {
    return this.audits.slice(0, limit).map((a) => structuredClone(a));
  }

  async listAdminAuditsPage(cursor: string | undefined, limit: number): Promise<{ audits: AdminAuditEntry[]; nextCursor?: string }> {
    const offset = cursor ? Number(Buffer.from(cursor, "base64url").toString("utf8")) : 0;
    const audits = this.audits.slice(offset, offset + limit).map(entry => structuredClone(entry));
    const next = offset + audits.length;
    return { audits, ...(next < this.audits.length ? { nextCursor: Buffer.from(String(next)).toString("base64url") } : {}) };
  }

  async voteOnMessagePoll(
    tripId: string,
    messageId: string,
    optionId: string,
    userSub: string
  ): Promise<TripMessage | null> {
    const key = `${tripId}#${messageId}`;
    const msg = this.chatMessages.get(key);
    if (!msg || !msg.toolPayload || msg.toolPayload.type !== "poll") return null;
    const updated: TripMessage & { tripId: string } = {
      ...msg,
      tripId,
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
    this.chatMessages.set(key, updated);
    const { tripId: _t, ...clean } = updated;
    return structuredClone(clean);
  }

  async toggleMessageReaction(
    tripId: string,
    messageId: string,
    reaction: "up" | "down" | "heart" | "celebrate",
    userSub: string
  ): Promise<TripMessage | null> {
    const key = `${tripId}#${messageId}`;
    const msg = this.chatMessages.get(key);
    if (!msg) return null;
    const reactions: Record<string, string[]> = {};
    for (const [k, users] of Object.entries(msg.reactions ?? {})) reactions[k] = [...users];
    const current = reactions[reaction] ?? [];
    if (current.includes(userSub)) {
      reactions[reaction] = current.filter((u) => u !== userSub);
    } else {
      if (reaction === "up" && reactions.down) reactions.down = reactions.down.filter((u) => u !== userSub);
      if (reaction === "down" && reactions.up) reactions.up = reactions.up.filter((u) => u !== userSub);
      reactions[reaction] = [...current, userSub];
    }
    for (const k of Object.keys(reactions)) if (!reactions[k].length) delete reactions[k];
    const updated: TripMessage & { tripId: string } = { ...msg, tripId, reactions };
    this.chatMessages.set(key, updated);
    const { tripId: _t, ...clean } = updated;
    return structuredClone(clean);
  }

  async markMessageViewed(tripId: string, messageId: string, userSub: string): Promise<TripMessage | null> {
    const key = `${tripId}#${messageId}`;
    const msg = this.chatMessages.get(key);
    if (!msg) return null;
    const viewedBy = [...new Set([...(msg.viewedBy ?? []), userSub])];
    const updated: TripMessage & { tripId: string } = { ...msg, tripId, viewedBy };
    this.chatMessages.set(key, updated);
    const { tripId: _t, ...clean } = updated;
    return structuredClone(clean);
  }

  async getConversationTurns(tripId: string, userSub: string): Promise<ConversationTurn[]> {
    return structuredClone(this.conversations.get(`${tripId}#${userSub}`) ?? []);
  }

  async appendConversationTurns(
    tripId: string,
    userSub: string,
    turns: ConversationTurn[],
    reset = false
  ): Promise<void> {
    const key = `${tripId}#${userSub}`;
    const merged = [...(reset ? [] : this.conversations.get(key) ?? []), ...turns].slice(-12);
    this.conversations.set(key, structuredClone(merged));
  }

  private albumIds = new Map<string, string>();
  async getOrCreateAlbumId(tripId: string): Promise<string> {
    if (!this.albumIds.has(tripId)) this.albumIds.set(tripId, crypto.randomUUID());
    return this.albumIds.get(tripId)!;
  }

  async hasThreadLike(threadId: string, userSub: string): Promise<boolean> {
    return this.threadHelpful.has(`${threadId}#${userSub}`);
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
