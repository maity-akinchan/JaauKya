import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type {
  AdminAuditEntry,
  ChatReactionKey,
  CircleConnection,
  CommunityComment,
  CommunityThread,
  ContentReport,
  ContentStatus,
  EnrichPlaceResponse,
  Feedback,
  RegionPosterOverride,
  Spot,
  SpotCategory,
  Trip,
  UserProfile,
  Version,
} from "@jaaukya/shared";
import { DynamoAdminStore } from "../repositories/admin-store.js";
import { DynamoBaseStore, type DynamoDocClient } from "../repositories/base.js";
import { DynamoCommunityStore } from "../repositories/community-store.js";
import { findSeededSpot, findSeededThread } from "../repositories/helpers.js";
import type { FullRepositoryPort } from "../repositories/ports.js";
import { DynamoProfileStore } from "../repositories/profile-store.js";
import { DynamoSpotStore } from "../repositories/spot-store.js";
import { DynamoTripStore } from "../repositories/trip-store.js";
import type {
  CircleInvite,
  ConversationTurn,
  MemberGrant,
  ParentGrant,
  StoredMediaRecord,
  StoredQuickUpdate,
  StoredReminder,
  TripDeletionState,
  TripMessage,
} from "../repositories/types.js";
import { CircleStore } from "../services/circle.js";

export type {
  AdminRepositoryPort,
  CommunityRepositoryPort,
  FullRepositoryPort,
  MediaRepositoryPort,
  ProfileRepositoryPort,
  TripRepositoryPort,
} from "../repositories/ports.js";
export type {
  CircleInvite,
  ConversationTurn,
  MemberGrant,
  ParentGrant,
  StoredMediaRecord,
  StoredQuickUpdate,
  StoredReminder,
  TripDeletionState,
  TripMessage,
} from "../repositories/types.js";
export { findSeededSpot, findSeededThread };

export class DynamoTripRepository extends DynamoBaseStore implements FullRepositoryPort {
  readonly circleStore: CircleStore;
  private readonly trips: DynamoTripStore;
  private readonly profiles: DynamoProfileStore;
  private readonly spots: DynamoSpotStore;
  private readonly community: DynamoCommunityStore;
  private readonly admin: DynamoAdminStore;

  constructor(
    tableName: string,
    client: DynamoDBClient = new DynamoDBClient({}),
    docClient?: DynamoDocClient
  ) {
    const doc =
      docClient ??
      DynamoDBDocumentClient.from(client, {
        marshallOptions: { removeUndefinedValues: true },
      });
    super(doc, tableName);
    this.circleStore = new CircleStore(doc, tableName);
    this.trips = new DynamoTripStore(doc, tableName, this.circleStore);
    this.profiles = new DynamoProfileStore(doc, tableName);
    this.spots = new DynamoSpotStore(doc, tableName);
    this.community = new DynamoCommunityStore(doc, tableName, (tripId) =>
      this.trips.listQuickUpdates(tripId)
    );
    this.admin = new DynamoAdminStore(doc, tableName, this.spots, this.community);
  }

  // ---- Trips, Chat, Family Versions, Updates & Reminders ----
  messagePage(tripId: string, cursor?: string, limit?: number) {
    return this.trips.messagePage(tripId, cursor, limit);
  }
  recentMessages(tripId: string): Promise<TripMessage[]> {
    return this.trips.recentMessages(tripId);
  }
  consumeUserQuota(input: { userSub: string; action: string; window: number; limit: number; expiresAt: number }) {
    return this.trips.consumeUserQuota(input);
  }
  listMembers(tripId: string): Promise<MemberGrant[]> {
    return this.trips.listMembers(tripId);
  }
  removeMember(tripId: string, userSub: string): Promise<void> {
    return this.trips.removeMember(tripId, userSub);
  }
  postMessage(tripId: string, message: TripMessage, userSub: string, answer?: TripMessage): Promise<void> {
    return this.trips.postMessage(tripId, message, userSub, answer);
  }
  voteOnMessagePoll(tripId: string, messageId: string, optionId: string, userSub: string) {
    return this.trips.voteOnMessagePoll(tripId, messageId, optionId, userSub);
  }
  toggleMessageReaction(tripId: string, messageId: string, reaction: ChatReactionKey, userSub: string) {
    return this.trips.toggleMessageReaction(tripId, messageId, reaction, userSub);
  }
  markMessageViewed(tripId: string, messageId: string, userSub: string) {
    return this.trips.markMessageViewed(tripId, messageId, userSub);
  }
  getConversationTurns(tripId: string, userSub: string): Promise<ConversationTurn[]> {
    return this.trips.getConversationTurns(tripId, userSub);
  }
  appendConversationTurns(tripId: string, userSub: string, turns: ConversationTurn[], reset?: boolean) {
    return this.trips.appendConversationTurns(tripId, userSub, turns, reset);
  }
  getTrip(tripId: string): Promise<Trip | null> {
    return this.trips.getTrip(tripId);
  }
  listTravelerTripIds(userSub: string): Promise<string[]> {
    return this.trips.listTravelerTripIds(userSub);
  }
  listTravelerTrips(userSub: string): Promise<Trip[]> {
    return this.trips.listTravelerTrips(userSub);
  }
  listParentGrants(parentSub: string): Promise<ParentGrant[]> {
    return this.trips.listParentGrants(parentSub);
  }
  getMemberGrant(tripId: string, userSub: string): Promise<MemberGrant | null> {
    return this.trips.getMemberGrant(tripId, userSub);
  }
  canReadSocialRoom(roomId: string, userSub: string): Promise<boolean> {
    return this.trips.canReadSocialRoom(roomId, userSub);
  }
  getParentGrant(tripId: string, parentSub: string): Promise<ParentGrant | null> {
    return this.trips.getParentGrant(tripId, parentSub);
  }
  regionPlannerFloor(regionCode: string): Promise<number | null> {
    return this.trips.regionPlannerFloor(regionCode);
  }
  createTrip(trip: Trip, owner: MemberGrant): Promise<Trip> {
    return this.trips.createTrip(trip, owner);
  }
  saveTripOptimistic(trip: Trip, expectedRevision: number): Promise<Trip> {
    return this.trips.saveTripOptimistic(trip, expectedRevision);
  }
  deleteTrip(tripId: string): Promise<void> {
    return this.trips.deleteTrip(tripId);
  }
  cleanupDeletedTrip(tripId: string): Promise<void> {
    return this.trips.cleanupDeletedTrip(tripId);
  }
  markTripDeletionRetry(tripId: string): Promise<void> {
    return this.trips.markTripDeletionRetry(tripId);
  }
  putMemberGrant(grant: MemberGrant): Promise<void> {
    return this.trips.putMemberGrant(grant);
  }
  putFamilyVersion(tripId: string, version: Version, parentGrant?: ParentGrant): Promise<void> {
    return this.trips.putFamilyVersion(tripId, version, parentGrant);
  }
  getFamilyVersion(tripId: string, versionNumber: number): Promise<Version | null> {
    return this.trips.getFamilyVersion(tripId, versionNumber);
  }
  listFamilyVersions(tripId: string): Promise<Version[]> {
    return this.trips.listFamilyVersions(tripId);
  }
  appendFeedback(tripId: string, versionNumber: number, feedback: Feedback): Promise<void> {
    return this.trips.appendFeedback(tripId, versionNumber, feedback);
  }
  revokeFamilyVersion(tripId: string, versionNumber: number, parentSub?: string): Promise<void> {
    return this.trips.revokeFamilyVersion(tripId, versionNumber, parentSub);
  }
  putQuickUpdate(update: StoredQuickUpdate): Promise<void> {
    return this.trips.putQuickUpdate(update);
  }
  listQuickUpdates(tripId: string): Promise<StoredQuickUpdate[]> {
    return this.trips.listQuickUpdates(tripId);
  }
  putReminder(reminder: StoredReminder): Promise<void> {
    return this.trips.putReminder(reminder);
  }
  getReminder(tripId: string, reminderId: string): Promise<StoredReminder | null> {
    return this.trips.getReminder(tripId, reminderId);
  }

  // ---- Profiles & Circle ----
  getProfile(userSub: string): Promise<UserProfile | null> {
    return this.profiles.getProfile(userSub);
  }
  putProfile(profile: UserProfile): Promise<UserProfile> {
    return this.profiles.putProfile(profile);
  }
  getProfilesByPhoneHashes(hashes: string[]) {
    return this.profiles.getProfilesByPhoneHashes(hashes);
  }
  getProfileByEmail(email: string): Promise<UserProfile | null> {
    return this.profiles.getProfileByEmail(email);
  }
  createCircleInvite(digest: string, invite: CircleInvite): Promise<void> {
    return this.profiles.createCircleInvite(digest, invite);
  }
  getCircleInvite(digest: string): Promise<CircleInvite | null> {
    return this.profiles.getCircleInvite(digest);
  }
  redeemCircleInvite(digest: string, invite: CircleInvite, connection: CircleConnection, reciprocal: CircleConnection) {
    return this.profiles.redeemCircleInvite(digest, invite, connection, reciprocal);
  }
  listCircleConnections(ownerSub: string): Promise<CircleConnection[]> {
    return this.profiles.listCircleConnections(ownerSub);
  }
  putCircleConnection(connection: CircleConnection): Promise<CircleConnection> {
    return this.profiles.putCircleConnection(connection);
  }
  updateCircleLabels(ownerSub: string, id: string, labels: Pick<CircleConnection, "relation" | "closeFriend">) {
    return this.profiles.updateCircleLabels(ownerSub, id, labels);
  }
  deleteCircleConnection(ownerSub: string, connectionId: string): Promise<boolean> {
    return this.profiles.deleteCircleConnection(ownerSub, connectionId);
  }

  // ---- Spots, Ratings, Highlights, Region Posters & Enrichment Cache ----
  listRegionSpots(regionCode: string, category?: SpotCategory): Promise<Spot[]> {
    return this.spots.listRegionSpots(regionCode, category);
  }
  listCatalogEntries(): Promise<Spot[]> {
    return this.spots.listCatalogEntries();
  }
  saveCatalogSpot(spot: Spot, previous: Spot | null): Promise<Spot> {
    return this.spots.saveCatalogSpot(spot, previous);
  }
  getSpot(spotId: string): Promise<Spot | null> {
    return this.spots.getSpot(spotId);
  }
  putSpot(spot: Spot): Promise<Spot> {
    return this.spots.putSpot(spot);
  }
  materializeSpot(spot: Spot): Promise<Spot> {
    return this.spots.materializeSpot(spot);
  }
  rateSpot(input: { spotId: string; userSub: string; rating: number; fallbackSpot?: Spot }) {
    return this.spots.rateSpot(input);
  }
  toggleSpotHighlight(input: { spotId: string; userSub: string; fallbackSpot?: Spot }) {
    return this.spots.toggleSpotHighlight(input);
  }
  listUserHighlightedSpotIds(userSub: string, spotIds: string[]): Promise<Set<string>> {
    return this.spots.listUserHighlightedSpotIds(userSub, spotIds);
  }
  getRegionPoster(regionCode: string): Promise<RegionPosterOverride | null> {
    return this.spots.getRegionPoster(regionCode);
  }
  listRegionPosters(): Promise<RegionPosterOverride[]> {
    return this.spots.listRegionPosters();
  }
  putRegionPoster(override: RegionPosterOverride): Promise<RegionPosterOverride> {
    return this.spots.putRegionPoster(override);
  }
  getCachedPlaceEnrichment(cacheKey: string): Promise<EnrichPlaceResponse | null> {
    return this.spots.getCachedPlaceEnrichment(cacheKey);
  }
  putCachedPlaceEnrichment(cacheKey: string, response: EnrichPlaceResponse, ttlSeconds?: number) {
    return this.spots.putCachedPlaceEnrichment(cacheKey, response, ttlSeconds);
  }

  // ---- Community Threads, Comments & Helpful Votes ----
  getOrCreateAlbumId(tripId: string): Promise<string> {
    return this.community.getOrCreateAlbumId(tripId);
  }
  hasThreadLike(threadId: string, userSub: string): Promise<boolean> {
    return this.community.hasThreadLike(threadId, userSub);
  }
  listPhotoThreads(
    region: string,
    before: string | undefined,
    author: string | undefined,
    canRead: (thread: CommunityThread) => Promise<boolean>,
    limit: number,
    viewer?: string
  ): Promise<CommunityThread[]> {
    return this.community.listPhotoThreads(region, before, author, canRead, limit, viewer);
  }
  listRegionThreads(regionCode: string): Promise<CommunityThread[]> {
    return this.community.listRegionThreads(regionCode);
  }
  getThread(threadId: string): Promise<CommunityThread | null> {
    return this.community.getThread(threadId);
  }
  putThread(thread: CommunityThread): Promise<CommunityThread> {
    return this.community.putThread(thread);
  }
  deleteThread(threadId: string): Promise<boolean> {
    return this.community.deleteThread(threadId);
  }
  isViewOnceConsumed(scope: "trip" | "social", targetId: string, mediaId: string, viewerSub: string) {
    return this.community.isViewOnceConsumed(scope, targetId, mediaId, viewerSub);
  }
  materializeThread(thread: CommunityThread): Promise<CommunityThread> {
    return this.community.materializeThread(thread);
  }
  listThreadComments(threadId: string): Promise<CommunityComment[]> {
    return this.community.listThreadComments(threadId);
  }
  addThreadComment(comment: CommunityComment, fallbackThread?: CommunityThread) {
    return this.community.addThreadComment(comment, fallbackThread);
  }
  toggleThreadHelpful(input: { threadId: string; userSub: string; fallbackThread?: CommunityThread }) {
    return this.community.toggleThreadHelpful(input);
  }

  // ---- Admin Portal, Reports & Audit Trail ----
  listAllProfiles(): Promise<UserProfile[]> {
    return this.admin.listAllProfiles();
  }
  listProfilesPage(cursor: string | undefined, limit: number) {
    return this.admin.listProfilesPage(cursor, limit);
  }
  listAllTrips(): Promise<Trip[]> {
    return this.admin.listAllTrips();
  }
  listAllSpots(): Promise<Spot[]> {
    return this.admin.listAllSpots();
  }
  listAllThreads(): Promise<CommunityThread[]> {
    return this.admin.listAllThreads();
  }
  listTripDeletionStates(): Promise<TripDeletionState[]> {
    return this.admin.listTripDeletionStates();
  }
  listPendingChatMessages(): Promise<Array<{ tripId: string; message: TripMessage }>> {
    return this.admin.listPendingChatMessages();
  }
  listPendingComments(): Promise<CommunityComment[]> {
    return this.admin.listPendingComments();
  }
  updateCommentModerationStatus(threadId: string, commentId: string, status: ContentStatus) {
    return this.admin.updateCommentModerationStatus(threadId, commentId, status);
  }
  updateChatMessageModerationStatus(
    tripId: string,
    messageId: string,
    status: "active" | "pending" | "hidden" | "removed"
  ) {
    return this.admin.updateChatMessageModerationStatus(tripId, messageId, status);
  }
  updateSpotModerationStatus(spotId: string, status: ContentStatus): Promise<Spot | null> {
    return this.admin.updateSpotModerationStatus(spotId, status);
  }
  updateThreadModerationStatus(threadId: string, status: ContentStatus): Promise<CommunityThread | null> {
    return this.admin.updateThreadModerationStatus(threadId, status);
  }
  putContentReport(report: ContentReport): Promise<ContentReport> {
    return this.admin.putContentReport(report);
  }
  getContentReport(reportId: string): Promise<ContentReport | null> {
    return this.admin.getContentReport(reportId);
  }
  listContentReports(): Promise<ContentReport[]> {
    return this.admin.listContentReports();
  }
  listContentReportsPage(cursor: string | undefined, limit: number) {
    return this.admin.listContentReportsPage(cursor, limit);
  }
  updateContentReport(report: ContentReport): Promise<ContentReport> {
    return this.admin.updateContentReport(report);
  }
  putAdminAudit(entry: AdminAuditEntry): Promise<AdminAuditEntry> {
    return this.admin.putAdminAudit(entry);
  }
  listAdminAudits(limit?: number): Promise<AdminAuditEntry[]> {
    return this.admin.listAdminAudits(limit);
  }
  listAdminAuditsPage(cursor: string | undefined, limit: number) {
    return this.admin.listAdminAuditsPage(cursor, limit);
  }
}

let cachedRepo: DynamoTripRepository | null = null;
export function defaultRepo(): DynamoTripRepository {
  if (!cachedRepo) {
    cachedRepo = new DynamoTripRepository(process.env.TABLE_NAME ?? "JaauKyaTable");
  }
  return cachedRepo;
}
