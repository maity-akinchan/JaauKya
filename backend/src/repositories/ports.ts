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
import type { CircleStore } from "../services/circle.js";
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
} from "./types.js";

export interface TripRepositoryPort {
  regionPlannerFloor?(regionCode: string): Promise<number | null>;
  listMembers?(tripId: string): Promise<MemberGrant[]>;
  removeMember?(tripId: string, userSub: string): Promise<void>;
  recentMessages?(tripId: string): Promise<TripMessage[]>;
  messagePage?(tripId: string, cursor?: string, limit?: number): Promise<{ messages: TripMessage[]; nextCursor?: string }>;
  postMessage?(tripId: string, message: TripMessage, userSub: string, answer?: TripMessage): Promise<void>;
  voteOnMessagePoll?(
    tripId: string,
    messageId: string,
    optionId: string,
    userSub: string
  ): Promise<TripMessage | null>;
  toggleMessageReaction?(
    tripId: string,
    messageId: string,
    reaction: ChatReactionKey,
    userSub: string
  ): Promise<TripMessage | null>;
  markMessageViewed?(
    tripId: string,
    messageId: string,
    userSub: string
  ): Promise<TripMessage | null>;
  getConversationTurns?(tripId: string, userSub: string): Promise<ConversationTurn[]>;
  appendConversationTurns?(
    tripId: string,
    userSub: string,
    turns: ConversationTurn[],
    reset?: boolean
  ): Promise<void>;
  getTrip(tripId: string): Promise<Trip | null>;
  listTravelerTripIds(userSub: string): Promise<string[]>;
  listTravelerTrips?(userSub: string): Promise<Trip[]>;
  listParentGrants(parentSub: string): Promise<ParentGrant[]>;
  getMemberGrant(tripId: string, userSub: string): Promise<MemberGrant | null>;
  canReadSocialRoom?(roomId: string, userSub: string): Promise<boolean>;
  getParentGrant(tripId: string, parentSub: string): Promise<ParentGrant | null>;
  createTrip(trip: Trip, owner: MemberGrant): Promise<Trip>;
  saveTripOptimistic(trip: Trip, expectedRevision: number): Promise<Trip>;
  deleteTrip(tripId: string): Promise<void>;
  cleanupDeletedTrip?(tripId: string): Promise<void>;
  markTripDeletionRetry?(tripId: string): Promise<void>;
  consumeUserQuota?(input: {
    userSub: string;
    action: string;
    window: number;
    limit: number;
    expiresAt: number;
  }): Promise<boolean>;
  putMemberGrant(grant: MemberGrant): Promise<void>;
  putFamilyVersion(tripId: string, version: Version, parentGrant?: ParentGrant): Promise<void>;
  getFamilyVersion(tripId: string, versionNumber: number): Promise<Version | null>;
  listFamilyVersions(tripId: string): Promise<Version[]>;
  appendFeedback(tripId: string, versionNumber: number, feedback: Feedback): Promise<void>;
  revokeFamilyVersion(tripId: string, versionNumber: number, parentSub?: string): Promise<void>;
  putQuickUpdate(update: StoredQuickUpdate): Promise<void>;
  listQuickUpdates(tripId: string): Promise<StoredQuickUpdate[]>;
  putReminder(reminder: StoredReminder): Promise<void>;
  getReminder(tripId: string, reminderId: string): Promise<StoredReminder | null>;
}

export interface ProfileRepositoryPort {
  circleStore?: CircleStore;
  createCircleInvite?(digest: string, invite: CircleInvite): Promise<void>;
  getCircleInvite?(digest: string): Promise<CircleInvite | null>;
  redeemCircleInvite?(digest: string, invite: CircleInvite, connection: CircleConnection, reciprocal: CircleConnection): Promise<boolean>;
  getProfile(userSub: string): Promise<UserProfile | null>;
  putProfile(profile: UserProfile): Promise<UserProfile>;
  getProfileByEmail(email: string): Promise<UserProfile | null>;
  listCircleConnections(ownerSub: string): Promise<CircleConnection[]>;
  putCircleConnection(connection: CircleConnection): Promise<CircleConnection>;
  updateCircleLabels(ownerSub: string, id: string, labels: Pick<CircleConnection, "relation" | "closeFriend">): Promise<CircleConnection | null>;
  deleteCircleConnection(ownerSub: string, connectionId: string): Promise<boolean>;
}

export interface CommunityRepositoryPort {
  listCatalogEntries?(): Promise<Spot[]>;
  listRegionSpots(regionCode: string, category?: SpotCategory): Promise<Spot[]>;
  getSpot(spotId: string): Promise<Spot | null>;
  putSpot(spot: Spot): Promise<Spot>;
  materializeSpot(spot: Spot): Promise<Spot>;
  rateSpot(input: {
    spotId: string;
    userSub: string;
    rating: number;
    fallbackSpot?: Spot;
  }): Promise<Spot>;
  toggleSpotHighlight(input: {
    spotId: string;
    userSub: string;
    fallbackSpot?: Spot;
  }): Promise<{ spot: Spot; highlighted: boolean }>;
  listUserHighlightedSpotIds(userSub: string, spotIds: string[]): Promise<Set<string>>;
  getOrCreateAlbumId?(tripId: string): Promise<string>;
  hasThreadLike?(threadId: string, userSub: string): Promise<boolean>;
  listPhotoThreads?(region: string, before: string | undefined, author: string | undefined,
    canRead: (thread: CommunityThread) => Promise<boolean>, limit: number, viewer?: string): Promise<CommunityThread[]>;
  listRegionThreads(regionCode: string): Promise<CommunityThread[]>;
  getThread(threadId: string): Promise<CommunityThread | null>;
  putThread(thread: CommunityThread): Promise<CommunityThread>;
  deleteThread?(threadId: string): Promise<boolean>;
  materializeThread(thread: CommunityThread): Promise<CommunityThread>;
  listThreadComments(threadId: string): Promise<CommunityComment[]>;
  addThreadComment(
    comment: CommunityComment,
    fallbackThread?: CommunityThread
  ): Promise<{ comment: CommunityComment; thread: CommunityThread }>;
  toggleThreadHelpful?(input: {
    threadId: string;
    userSub: string;
    fallbackThread?: CommunityThread;
  }): Promise<{ thread: CommunityThread; helpful: boolean }>;
  getRegionPoster?(regionCode: string): Promise<RegionPosterOverride | null>;
  listRegionPosters?(): Promise<RegionPosterOverride[]>;
  putRegionPoster?(override: RegionPosterOverride): Promise<RegionPosterOverride>;
  getCachedPlaceEnrichment?(cacheKey: string): Promise<EnrichPlaceResponse | null>;
  putCachedPlaceEnrichment?(
    cacheKey: string,
    response: EnrichPlaceResponse,
    ttlSeconds?: number
  ): Promise<void>;
}

export interface MediaRepositoryPort {
  putMediaRecord(record: StoredMediaRecord): Promise<StoredMediaRecord>;
  getMediaRecord(mediaId: string): Promise<StoredMediaRecord | null>;
}

export interface AdminRepositoryPort {
  saveCatalogSpot(spot: Spot, previous: Spot | null): Promise<Spot>;
  listAllProfiles(): Promise<UserProfile[]>;
  listProfilesPage?(cursor: string | undefined, limit: number): Promise<{ profiles: UserProfile[]; nextCursor?: string }>;
  listAllTrips(): Promise<Trip[]>;
  listAllSpots(): Promise<Spot[]>;
  listAllThreads(): Promise<CommunityThread[]>;
  listTripDeletionStates?(): Promise<TripDeletionState[]>;
  listPendingChatMessages?(): Promise<Array<{ tripId: string; message: TripMessage }>>;
  listPendingComments?(): Promise<CommunityComment[]>;
  updateCommentModerationStatus?(
    threadId: string,
    commentId: string,
    status: ContentStatus
  ): Promise<CommunityComment | null>;
  updateChatMessageModerationStatus?(
    tripId: string,
    messageId: string,
    status: "active" | "pending" | "hidden" | "removed"
  ): Promise<TripMessage | null>;
  updateSpotModerationStatus(spotId: string, status: ContentStatus): Promise<Spot | null>;
  updateThreadModerationStatus(threadId: string, status: ContentStatus): Promise<CommunityThread | null>;
  putContentReport(report: ContentReport): Promise<ContentReport>;
  getContentReport(reportId: string): Promise<ContentReport | null>;
  listContentReports(): Promise<ContentReport[]>;
  listContentReportsPage?(cursor: string | undefined, limit: number): Promise<{ reports: ContentReport[]; nextCursor?: string }>;
  updateContentReport(report: ContentReport): Promise<ContentReport>;
  putAdminAudit(entry: AdminAuditEntry): Promise<AdminAuditEntry>;
  listAdminAudits(limit?: number): Promise<AdminAuditEntry[]>;
  listAdminAuditsPage?(cursor: string | undefined, limit: number): Promise<{ audits: AdminAuditEntry[]; nextCursor?: string }>;
}

export type FullRepositoryPort = TripRepositoryPort &
  ProfileRepositoryPort &
  CommunityRepositoryPort &
  MediaRepositoryPort &
  AdminRepositoryPort;
