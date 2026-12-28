import { CircleStore, alertItem, noBlockChecks } from "../services/circle.js";
import { withoutPlanCosts } from "@jaaukya/shared";
import crypto from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  TransactGetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  applyReactionToggle,
  getRegionByCode,
  SEEDED_COMMUNITY_THREADS,
  SEEDED_SPOTS,
  type AdminAuditEntry,
  type AllowedMediaMime,
  type ChatReactionKey,
  type ChatToolPayload,
  type CircleConnection,
  type CommunityComment,
  type CommunityThread,
  type ContentReport,
  type ContentStatus,
  type EnrichPlaceResponse,
  type Feedback,
  type MediaScope,
  type RegionPosterOverride,
  type Spot,
  type SpotCategory,
  type Trip,
  type UserProfile,
  type Version,
} from "@jaaukya/shared";
import { assertValidRegionCode, HttpError } from "./http.js";

export interface MemberGrant {
  tripId: string;
  userSub: string;
  role: "OWNER" | "MEMBER";
  email?: string;
  name?: string;
}

export interface ParentGrant {
  tripId: string;
  parentSub: string;
  parentEmail?: string;
  recipientLabel: string;
  latestVersion: number;
  revoked: boolean;
  updatedAt: string;
}

export interface StoredQuickUpdate {
  id: string;
  tripId: string;
  authorSub: string;
  authorName: string;
  kind: string;
  message: string;
  createdAt: string;
  nextUpdateAtIso?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  checkpointName?: string;
  autoDetected?: boolean;
  mediaId?: string;
  mediaType?: "image" | "video" | "audio";
  viewOnce?: boolean;
  viewedBy?: string[];
}

export interface StoredReminder {
  id: string;
  tripId: string;
  scheduleName: string;
  dueAtIso: string;
  createdAt: string;
  authorName: string;
  cancelled: boolean;
}

export interface StoredMediaRecord {
  mediaId: string;
  objectKey: string;
  scope: MediaScope;
  targetId: string;
  contentType: AllowedMediaMime;
  fileSizeBytes: number;
  ownerSub: string;
  createdAt: string;
}

export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
  at: string;
}

export interface TripMessage {
  id: string;
  author: string;
  topic: string;
  text: string;
  sentAt: string;
  moderationStatus?: "active" | "pending" | "hidden" | "removed";
  toolPayload?: ChatToolPayload;
  tags?: string[];
  mediaId?: string;
  mediaType?: "image" | "video" | "audio";
  viewOnce?: boolean;
  viewedBy?: string[];
  reactions?: Record<string, string[]>;
}

export interface TripDeletionState {
  tripId: string;
  status: "pending" | "running" | "retrying" | "complete";
  cleanupBatchCount: number;
  deletedAt?: string;
  lastErrorAt?: string;
}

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

export type CircleInvite = { ownerSub: string; expiresAt: number };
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

const padVersion = (n: number) => String(n).padStart(5, "0");

function decodeCursor(cursor: string | undefined, expectedPk: string): Record<string, unknown> | undefined {
  if (!cursor) return undefined;
  try {
    const key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<string, unknown>;
    if (key.PK !== expectedPk || typeof key.SK !== "string") throw new Error("invalid key");
    return key;
  } catch {
    throw new HttpError(400, "INVALID_CURSOR", "Invalid admin pagination cursor.");
  }
}

function encodeCursor(key: Record<string, unknown> | undefined): string | undefined {
  return key ? Buffer.from(JSON.stringify(key)).toString("base64url") : undefined;
}

export function findSeededSpot(spotId: string): Spot | undefined {
  return SEEDED_SPOTS.find((s) => s.id === spotId);
}

export function findSeededThread(threadId: string): CommunityThread | undefined {
  return SEEDED_COMMUNITY_THREADS.find((t) => t.id === threadId);
}

function readVersion(version: Version): Version {
  if (version.costs !== false) return version;
  return { ...version, trip: { ...version.trip, budget: 0, options: version.trip.options.map(withoutPlanCosts) } };
}

export class DynamoTripRepository implements FullRepositoryPort {
  get circleStore() { return new CircleStore(this.doc,this.tableName); }
  private readonly doc: Pick<DynamoDBDocumentClient, "send">;

  constructor(
    private readonly tableName: string,
    client: DynamoDBClient = new DynamoDBClient({}),
    docClient?: Pick<DynamoDBDocumentClient, "send">
  ) {
    this.doc =
      docClient ??
      DynamoDBDocumentClient.from(client, {
        marshallOptions: { removeUndefinedValues: true },
      });
  }

  async messagePage(
    tripId: string,
    cursor?: string,
    limit = 60
  ): Promise<{ messages: TripMessage[]; nextCursor?: string }> {
    let exclusiveStartKey: Record<string, unknown> | undefined;
    if (cursor) {
      try {
        const key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<string, unknown>;
        if (key.PK !== `TRIP#${tripId}` || typeof key.SK !== "string" || !key.SK.startsWith("CHAT#")) {
          throw new Error("invalid cursor");
        }

        exclusiveStartKey = key;
      } catch {
        throw new HttpError(400, "INVALID_CURSOR", "Invalid chat pagination cursor.");
      }
    }
    const result = await this.doc.send(new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: "PK = :trip AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":trip": "TRIP#" + tripId, ":prefix": "CHAT#" },
      Limit: Math.min(Math.max(1, limit), 100), ScanIndexForward: false, ConsistentRead: true,
      ExclusiveStartKey: exclusiveStartKey,
    }));
    const lastKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
    return {
      messages: (result.Items ?? [])
        .map(row => row.message as TripMessage)
        .filter(message => !message.moderationStatus || message.moderationStatus === "active")
        .reverse(),
      ...(lastKey ? { nextCursor: Buffer.from(JSON.stringify(lastKey)).toString("base64url") } : {}),
    };
  }

  async recentMessages(tripId: string): Promise<TripMessage[]> {
    return (await this.messagePage(tripId)).messages;
  }

  async consumeUserQuota(input: {
    userSub: string;
    action: string;
    window: number;
    limit: number;
    expiresAt: number;
  }): Promise<boolean> {
    const userKey = crypto.createHash("sha256").update(input.userSub).digest("hex");
    try {
      await this.doc.send(new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `QUOTA#${userKey}`, SK: `${input.action}#${input.window}` },
        UpdateExpression: "SET expiresAt = :expiresAt ADD #count :one",
        ConditionExpression: "attribute_not_exists(#count) OR #count < :limit",
        ExpressionAttributeNames: { "#count": "count" },
        ExpressionAttributeValues: {
          ":expiresAt": input.expiresAt,
          ":one": 1,
          ":limit": input.limit,
        },
      }));
      return true;
    } catch (error) {
      if ((error as { name?: string })?.name === "ConditionalCheckFailedException") return false;
      throw error;
    }
  }

  async listMembers(tripId: string): Promise<MemberGrant[]> {
    const grants: MemberGrant[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName, ConsistentRead: true,
        KeyConditionExpression: "PK = :trip AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":trip": "TRIP#" + tripId, ":prefix": "MEMBER#" },
        ExclusiveStartKey: cursor,
      }));
      grants.push(...(page.Items ?? []).map(row => row.grant as MemberGrant));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return grants;
  }

  async removeMember(tripId: string, userSub: string): Promise<void> {
    await this.doc.send(new DeleteCommand({
      TableName: this.tableName, Key: { PK: "TRIP#" + tripId, SK: "MEMBER#" + userSub },
      ConditionExpression: "#grant.#role = :member",
      ExpressionAttributeNames: { "#grant": "grant", "#role": "role" },
      ExpressionAttributeValues: { ":member": "MEMBER" },
    }));
  }

  async postMessage(tripId: string, message: TripMessage, userSub: string, answer?: TripMessage): Promise<void> {
    const PK = "TRIP#" + tripId;
    const rows = answer ? [message, answer] : [message];
    await this.doc.send(new TransactWriteCommand({ TransactItems: [
      { ConditionCheck: { TableName: this.tableName, Key: { PK, SK: "META" },
        ConditionExpression: "attribute_exists(revision)" } },
      { ConditionCheck: { TableName: this.tableName, Key: { PK, SK: "MEMBER#" + userSub },
        ConditionExpression: "attribute_exists(PK)" } },
      ...rows.map((entry, index) => ({ Put: { TableName: this.tableName,
        Item: {
          PK,
          SK: "CHAT#" + message.sentAt + "#" + message.id + "#" + index,
          entityType: "CHAT",
          tripId,
          userSub,
          message: entry,
        },
      } })),
    ] }));
  }

  // ---- v1 Trip Methods ----

  async getTrip(tripId: string): Promise<Trip | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: "META" },
        ConsistentRead: true,
      })
    );
    return (res.Item?.data as Trip | undefined) ?? null;
  }

  async listTravelerTripIds(userSub: string): Promise<string[]> {
    const ids: string[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
        ExpressionAttributeValues: { ":pk": `USER#${userSub}`, ":prefix": "TRIP#" },
        ExclusiveStartKey: cursor,
      }));
      ids.push(...(res.Items ?? []).map((item) => String(item.tripId)));
      cursor = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (cursor);
    return ids;
  }

  async listTravelerTrips(userSub: string): Promise<Trip[]> {
    const ids = await this.listTravelerTripIds(userSub);
    const trips: Trip[] = [];
    for (let offset = 0; offset < ids.length; offset += 100) {
      const chunk = ids.slice(offset, offset + 100);
      let keys = chunk.map(id => ({ PK: `TRIP#${id}`, SK: "META" }));
      for (let attempt = 0; keys.length > 0 && attempt < 6; attempt++) {
        const result = await this.doc.send(new BatchGetCommand({
          RequestItems: { [this.tableName]: { Keys: keys, ConsistentRead: true } },
        }));
        for (const row of result.Responses?.[this.tableName] ?? []) {
          if (row.entityType === "TRIP" && row.data) trips.push(row.data as Trip);
        }
        keys = (result.UnprocessedKeys?.[this.tableName]?.Keys ?? []) as typeof keys;
        if (keys.length && attempt < 5) await new Promise(resolve => setTimeout(resolve, 20 * (2 ** attempt)));
      }
      if (keys.length) throw new Error("Unable to read all authorized trips after batch retries.");
    }
    return trips;
  }

  async listParentGrants(parentSub: string): Promise<ParentGrant[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `USER#${parentSub}`,
          ":prefix": "PARENT_TRIP#",
        },
      })
    );
    const grants = await Promise.all((res.Items ?? []).map((item) =>
      this.getParentGrant(String(item.tripId), parentSub)
    ));
    return grants.filter((grant): grant is ParentGrant => !!grant && !grant.revoked);
  }

  // A deleted trip may still have historical records. Never authorize access
  // from a dangling membership or parent grant, even during index propagation.
  private async readActiveGrant<T>(tripId: string, sk: string): Promise<T | null> {
    const PK = `TRIP#${tripId}`;
    const response = await this.doc.send(new TransactGetCommand({
      TransactItems: [
        { Get: { TableName: this.tableName, Key: { PK, SK: "META" }, ProjectionExpression: "revision" } },
        { Get: { TableName: this.tableName, Key: { PK, SK: sk } } },
      ],
    }));
    if (!response.Responses?.[0]?.Item?.revision) return null;
    return (response.Responses[1]?.Item?.grant as T | undefined) ?? null;
  }

  async getMemberGrant(tripId: string, userSub: string): Promise<MemberGrant | null> {
    return this.readActiveGrant(tripId, `MEMBER#${userSub}`);
  }

  async canReadSocialRoom(roomId: string, userSub: string): Promise<boolean> {
    const result = await this.doc.send(new GetCommand({
      TableName: this.tableName,
      Key: { PK: `ROOM#${roomId}`, SK: "META" },
      ConsistentRead: true,
    }));
    const room = result.Item?.room as {
      kind?:string; people?: Array<{ sub: string; status: string }>;
      tripId?: string;
    } | undefined;
    if (!room) return false;
    const member = room?.people?.find((person) => person.sub === userSub);
    if (!member || (member.status !== "owner" && member.status !== "joined")) return false;
    const peer=room.people?.find(p=>p.sub!==userSub);
    if(room.kind==="direct" && peer && await this.circleStore.blocked(userSub,peer.sub)) return false;
    return !room.tripId || Boolean(await this.getMemberGrant(room.tripId, userSub));
  }

  async getParentGrant(tripId: string, parentSub: string): Promise<ParentGrant | null> {
    return this.readActiveGrant(tripId, `PARENT#${parentSub}`);
  }

  // A cumulative lower bound for unique creators since rollout. No dates,
  // sub-regions, personal fields, or markers leave the repository.
  async regionPlannerFloor(regionCode: string): Promise<number | null> {
    const region = assertValidRegionCode(regionCode);
    const result = await this.doc.send(new GetCommand({
      TableName: this.tableName,
      Key: { PK: "PLANNERS", SK: region.code },
      ProjectionExpression: "plannerTotal",
    }));
    const total = result.Item?.plannerTotal;
    if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 100) return null;
    return Math.floor(total / 100) * 100;
  }

  async createTrip(trip: Trip, owner: MemberGrant): Promise<Trip> {
    const initial: Trip = { ...trip, revision: 1 };
    const writes = [
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `TRIP#${initial.id}`,
            SK: "META",
            entityType: "TRIP",
            revision: initial.revision,
            data: initial,
            updatedAt: new Date().toISOString(),
          },
          ConditionExpression: "attribute_not_exists(PK)",
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `TRIP#${initial.id}`,
            SK: `MEMBER#${owner.userSub}`,
            GSI1PK: `USER#${owner.userSub}`,
            GSI1SK: `TRIP#${initial.id}`,
            entityType: "MEMBER",
            tripId: initial.id,
            grant: owner,
          },
        },
      },
    ];
    // Only count the authenticated creator at creation. Never classify free text,
    // count companions, or change historical figures when plans are edited.
    const region = getRegionByCode((initial.regionCode ?? "").trim().toUpperCase());
    if (!region || owner.role !== "OWNER") {
      await this.doc.send(new TransactWriteCommand({ TransactItems: writes }));
      return initial;
    }

    // A pseudonymous per-region marker deduplicates the same verified account
    // across trips without storing its raw identity, trip ID or a timestamp.
    const marker = crypto.createHash("sha256")
      .update(JSON.stringify(["planner-v1", region.code, owner.userSub])).digest("hex");
    try {
      await this.doc.send(new TransactWriteCommand({
        TransactItems: [
          ...writes,
          { Put: {
            TableName: this.tableName,
            Item: { PK: "PLANNER#" + marker, SK: "ONCE" },
            ConditionExpression: "attribute_not_exists(PK)",
          } },
          { Update: {
            TableName: this.tableName,
            Key: { PK: "PLANNERS", SK: region.code },
            UpdateExpression: "ADD plannerTotal :one",
            ExpressionAttributeValues: { ":one": 1 },
          } },
        ],
      }));
    } catch (err: unknown) {
      const failure = err as { name?: string; CancellationReasons?: Array<{ Code?: string }> };
      if (failure.name !== "TransactionCanceledException" ||
          failure.CancellationReasons?.[writes.length]?.Code !== "ConditionalCheckFailed") {
        throw err;
      }
      // Already counted. Preserve the trip ID reservation and grant conditions.
      await this.doc.send(new TransactWriteCommand({ TransactItems: writes }));
    }
    return initial;
  }

  async saveTripOptimistic(trip: Trip, expectedRevision: number): Promise<Trip> {
    const next: Trip = { ...trip, revision: expectedRevision + 1 };
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            PK: `TRIP#${next.id}`,
            SK: "META",
            entityType: "TRIP",
            revision: next.revision,
            data: next,
            updatedAt: new Date().toISOString(),
          },
          ConditionExpression: "revision = :expected",
          ExpressionAttributeValues: { ":expected": expectedRevision },
        })
      );
      return next;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        const latest = await this.getTrip(trip.id);
        throw new HttpError(
          409,
          "REVISION_CONFLICT",
          "Trip was updated by another group member. Refresh and retry.",
          { currentRevision: latest?.revision ?? null }
        );
      }
      throw err;
    }
  }

  async deleteTrip(tripId: string): Promise<void> {
    await this.doc.send(
      // Reserve the ID so new trips cannot inherit old access grants.
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `TRIP#${tripId}`,
          SK: "META",
          entityType: "DELETED_TRIP",
          deletionStatus: "pending",
          deletedAt: new Date().toISOString(),
        },
      })
    );
  }

  async cleanupDeletedTrip(tripId: string): Promise<void> {
    const PK = `TRIP#${tripId}`;
    const tombstone = await this.doc.send(new GetCommand({
      TableName: this.tableName,
      Key: { PK, SK: "META" },
      ConsistentRead: true,
    }));
    if (tombstone.Item?.entityType !== "DELETED_TRIP") {
      throw new Error("Trip cleanup requires a persisted deletion tombstone.");
    }
    await this.doc.send(new UpdateCommand({
      TableName: this.tableName,
      Key: { PK, SK: "META" },
      UpdateExpression: "SET deletionStatus = :running",
      ExpressionAttributeValues: { ":running": "running" },
    }));

    while (true) {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": PK },
        Limit: 25,
        ConsistentRead: true,
      }));
      const keys = (page.Items ?? [])
        .filter(row => row.SK !== "META")
        .map(row => ({ PK: row.PK, SK: row.SK }));
      if (keys.length === 0) break;
      let pending = keys;
      for (let attempt = 0; pending.length > 0 && attempt < 6; attempt++) {
        const result = await this.doc.send(new BatchWriteCommand({
          RequestItems: {
            [this.tableName]: pending.map(Key => ({ DeleteRequest: { Key } })),
          },
        }));
        pending = (result.UnprocessedItems?.[this.tableName] ?? [])
          .map(request => request.DeleteRequest?.Key)
          .filter((key): key is { PK: string; SK: string } => !!key);
        if (pending.length && attempt < 5) await new Promise(resolve => setTimeout(resolve, 25 * (2 ** attempt)));
      }
      if (pending.length) throw new Error("Trip deletion batch could not be completed.");
      await this.doc.send(new UpdateCommand({
        TableName: this.tableName,
        Key: { PK, SK: "META" },
        UpdateExpression: "SET deletionStatus = :running ADD cleanupBatchCount :one",
        ExpressionAttributeValues: { ":running": "running", ":one": 1 },
      }));
    }
    await this.doc.send(new UpdateCommand({
      TableName: this.tableName,
      Key: { PK, SK: "META" },
      UpdateExpression: "SET deletionStatus = :complete",
      ConditionExpression: "entityType = :deleted",
      ExpressionAttributeValues: { ":complete": "complete", ":deleted": "DELETED_TRIP" },
    }));
  }

  async markTripDeletionRetry(tripId: string): Promise<void> {
    await this.doc.send(new UpdateCommand({
      TableName: this.tableName,
      Key: { PK: `TRIP#${tripId}`, SK: "META" },
      UpdateExpression: "SET deletionStatus = :retrying, lastErrorAt = :now ADD deletionAttempts :one",
      ConditionExpression: "entityType = :deleted",
      ExpressionAttributeValues: {
        ":retrying": "retrying",
        ":deleted": "DELETED_TRIP",
        ":now": new Date().toISOString(),
        ":one": 1,
      },
    }));
  }

  async putMemberGrant(grant: MemberGrant): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `TRIP#${grant.tripId}`,
          SK: `MEMBER#${grant.userSub}`,
          GSI1PK: `USER#${grant.userSub}`,
          GSI1SK: `TRIP#${grant.tripId}`,
          entityType: "MEMBER",
          tripId: grant.tripId,
          grant,
        },
      })
    );
  }

  async putFamilyVersion(
    tripId: string,
    version: Version,
    parentGrant?: ParentGrant
  ): Promise<void> {
    const items: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]> = [
      {
        ConditionCheck: {
          TableName: this.tableName,
          Key: { PK: `TRIP#${tripId}`, SK: "META" },
          ConditionExpression: "revision = :reviewed",
          ExpressionAttributeValues: { ":reviewed": version.trip.revision },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `TRIP#${tripId}`,
            SK: `VERSION#${padVersion(version.number)}`,
            entityType: "VERSION",
            versionNumber: version.number,
            version,
          },
          ConditionExpression: "attribute_not_exists(SK)",
        },
      },
    ];
    if (parentGrant) {
      items.push({
        Put: {
          TableName: this.tableName,
          Item: {
            PK: `TRIP#${tripId}`,
            SK: `PARENT#${parentGrant.parentSub}`,
            GSI1PK: `USER#${parentGrant.parentSub}`,
            GSI1SK: `PARENT_TRIP#${tripId}`,
            entityType: "PARENT_GRANT",
            tripId,
            grant: parentGrant,
          },
        },
      });
    }
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: items }));
    } catch (err) {
      const failure = err as { name?: string; CancellationReasons?: Array<{ Code?: string }> };
      if (failure.name === "TransactionCanceledException" &&
          failure.CancellationReasons?.some((reason) => reason.Code === "ConditionalCheckFailed" || reason.Code === "TransactionConflict")) {
        throw new HttpError(409, "REVISION_CONFLICT", "The trip or proposal changed. Review the latest plan and try again.");
      }
      throw err;
    }
  }

  async getFamilyVersion(tripId: string, versionNumber: number): Promise<Version | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `VERSION#${padVersion(versionNumber)}` },
        ConsistentRead: true,
      })
    );
    return res.Item?.version ? readVersion(res.Item.version as Version) : null;
  }

  async listFamilyVersions(tripId: string): Promise<Version[]> {
    const versions: Version[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": `TRIP#${tripId}`, ":prefix": "VERSION#" },
        ConsistentRead: true,
        ExclusiveStartKey: cursor,
      }));
      versions.push(...(page.Items ?? []).map((item) => readVersion(item.version as Version)));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return versions;
  }

  async appendFeedback(tripId: string, versionNumber: number, feedback: Feedback): Promise<void> {
    try {
      await this.doc.send(new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `VERSION#${padVersion(versionNumber)}` },
        UpdateExpression: "SET #v.#f = list_append(#v.#f, :feedback)",
        ConditionExpression: "#v.revoked = :false",
        ExpressionAttributeNames: { "#v": "version", "#f": "feedback" },
        ExpressionAttributeValues: { ":feedback": [feedback], ":false": false },
      }));
    } catch (err) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        throw new HttpError(409, "PROPOSAL_UNAVAILABLE", "This proposal is no longer open for feedback.");
      }
      throw err;
    }
  }

  async revokeFamilyVersion(
    tripId: string,
    versionNumber: number,
    parentSub?: string
  ): Promise<void> {
    const items: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]> = [
      {
        Update: {
          TableName: this.tableName,
          Key: { PK: `TRIP#${tripId}`, SK: `VERSION#${padVersion(versionNumber)}` },
          UpdateExpression: "SET #v.revoked = :true",
          ConditionExpression: "attribute_exists(#v)",
          ExpressionAttributeNames: { "#v": "version" },
          ExpressionAttributeValues: { ":true": true },
        },
      },
    ];
    if (parentSub) {
      const grant = await this.getParentGrant(tripId, parentSub);
      if (grant && !grant.revoked) {
        // Serialize changes to this recipient's inbox, including withdrawal of an
        // older version that might concurrently be selected as the fallback.
        const latest = grant.latestVersion === versionNumber
          ? (await this.listFamilyVersions(tripId)).filter((v) =>
              v.recipientSub === parentSub && !v.revoked && v.number < versionNumber
            ).pop()
          : undefined;
        const next = grant.latestVersion !== versionNumber ? grant : {
          ...grant,
          latestVersion: latest?.number ?? versionNumber,
          recipientLabel: latest?.recipient ?? grant.recipientLabel,
          revoked: !latest,
        };
        items.push({
          Update: {
            TableName: this.tableName,
            Key: { PK: `TRIP#${tripId}`, SK: `PARENT#${parentSub}` },
            UpdateExpression: "SET #g = :next",
            ConditionExpression: "#g = :previous",
            ExpressionAttributeNames: { "#g": "grant" },
            ExpressionAttributeValues: {
              ":previous": grant,
              ":next": { ...next, updatedAt: new Date().toISOString(), mutationId: crypto.randomUUID() },
            },
          },
        });
      }
    }
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: items }));
    } catch (err) {
      if ((err as { name?: string }).name === "TransactionCanceledException") {
        throw new HttpError(409, "PROPOSAL_CONFLICT", "Sharing changed. Refresh and try again.");
      }
      throw err;
    }
  }

  async putQuickUpdate(update: StoredQuickUpdate): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `TRIP#${update.tripId}`,
          SK: `UPDATE#${update.createdAt}#${update.id}`,
          entityType: "UPDATE",
          update,
        },
      })
    );
  }

  async listQuickUpdates(tripId: string): Promise<StoredQuickUpdate[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `TRIP#${tripId}`,
          ":prefix": "UPDATE#",
        },
        ScanIndexForward: false,
      })
    );
    return (res.Items ?? []).map((i) => i.update as StoredQuickUpdate);
  }

  async putReminder(reminder: StoredReminder): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `TRIP#${reminder.tripId}`,
          SK: `REMINDER#${reminder.id}`,
          entityType: "REMINDER",
          reminder,
        },
      })
    );
  }

  async getReminder(tripId: string, reminderId: string): Promise<StoredReminder | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `REMINDER#${reminderId}` },
      })
    );
    return (res.Item?.reminder as StoredReminder | undefined) ?? null;
  }

  // ---- v2 Profile & Circle Methods ----

  async getProfile(userSub: string): Promise<UserProfile | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `USER#${userSub}`, SK: "PROFILE" }, ConsistentRead: true,
      })
    );
    return (res.Item?.profile as UserProfile | undefined) ?? null;
  }

  async putProfile(profile: UserProfile): Promise<UserProfile> {
    const normalizedEmail = profile.email.trim().toLowerCase();
    const stored: UserProfile = {
      ...profile,
      email: normalizedEmail,
    };
    const item: Record<string, unknown> = {
      PK: `USER#${stored.userSub}`,
      SK: "PROFILE",
      entityType: "PROFILE",
      profile: stored,
      updatedAt: stored.updatedAt,
    };
    if (normalizedEmail) {
      item.GSI1PK = `EMAIL#${normalizedEmail}`;
      item.GSI1SK = "PROFILE";
    }
    if (stored.mobileVerified && stored.phoneHash) {
      await this.doc.send(new TransactWriteCommand({ TransactItems: [
        { Put: { TableName: this.tableName, Item: item } },
        { Put: { TableName: this.tableName,
          Item: { PK: `PHONE_HASH#${stored.phoneHash}`, SK: "PROFILE", userSub: stored.userSub, verified: true },
          ConditionExpression: "attribute_not_exists(PK) OR attribute_not_exists(verified) OR userSub = :sub",
          ExpressionAttributeValues: { ":sub": stored.userSub },
        } },
      ] }));
    } else {
      await this.doc.send(new PutCommand({ TableName: this.tableName, Item: item }));
    }
    return stored;
  }

  async getProfilesByPhoneHashes(hashes: string[]): Promise<Array<{ userSub: string; displayName: string; avatarUrl?: string; phoneHash: string }>> {
    const unique = [...new Set(hashes)].slice(0, 500);
    const results = await Promise.all(
      unique.map(async (phoneHash) => {
        const res = await this.doc.send(
          new GetCommand({
            TableName: this.tableName,
            Key: { PK: `PHONE_HASH#${phoneHash}`, SK: "PROFILE" },
          })
        );
        if (!res.Item?.verified || !res.Item.userSub) return null;
        const profile = await this.getProfile(String(res.Item.userSub));
        if (!profile?.mobileVerified || profile.phoneHash !== phoneHash || profile.accountStatus !== "active") return null;
        return {
          userSub: profile.userSub,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          phoneHash,
        };
      })
    );
    return results.filter((x): x is NonNullable<typeof x> => x !== null);
  }

  async getProfileByEmail(email: string): Promise<UserProfile | null> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) return null;
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `EMAIL#${normalizedEmail}`,
          ":sk": "PROFILE",
        },
        Limit: 1,
      })
    );
    return (res.Items?.[0]?.profile as UserProfile | undefined) ?? null;
  }

  async createCircleInvite(digest: string, invite: CircleInvite): Promise<void> {
    await this.doc.send(new PutCommand({
      TableName: this.tableName,
      Item: { PK: "INVITE#" + digest, SK: "CIRCLE", entityType: "CIRCLE_INVITE", ...invite },
      ConditionExpression: "attribute_not_exists(PK)",
    }));
  }

  async getCircleInvite(digest: string): Promise<CircleInvite | null> {
    const result = await this.doc.send(new GetCommand({
      TableName: this.tableName, Key: { PK: "INVITE#" + digest, SK: "CIRCLE" }, ConsistentRead: true,
    }));
    return result.Item ? { ownerSub: String(result.Item.ownerSub), expiresAt: Number(result.Item.expiresAt) } : null;
  }

  async redeemCircleInvite(digest: string, invite: CircleInvite, connection: CircleConnection, reciprocal: CircleConnection): Promise<boolean> {
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: [
        { Delete: { TableName: this.tableName, Key: { PK: "INVITE#" + digest, SK: "CIRCLE" },
          ConditionExpression: "ownerSub = :owner AND expiresAt > :now",
          ExpressionAttributeValues: { ":owner": invite.ownerSub, ":now": Math.floor(Date.now() / 1000) } } },
        ...noBlockChecks(this.tableName,connection.ownerSub,reciprocal.ownerSub),
        { Put: { TableName:this.tableName, Item:alertItem(connection.ownerSub,connection.displayName+" accepted your invitation") } },
        ...[connection, reciprocal].map((c) => ({ Update: {
          TableName: this.tableName, Key: { PK: "USER#" + c.ownerSub, SK: "CIRCLE#" + c.connectionId },
          UpdateExpression: "SET entityType = :type, #c = if_not_exists(#c, :contact)",
          ExpressionAttributeNames: { "#c": "connection" },
          ExpressionAttributeValues: { ":type": "CIRCLE", ":contact": c },
        } })),
      ] }));
      return true;
    } catch (error) {
      if ((error as { name?: string }).name === "TransactionCanceledException") return false;
      throw error;
    }
  }

  async listCircleConnections(ownerSub: string): Promise<CircleConnection[]> {
    const res = await this.doc.send(
      new QueryCommand({
        ConsistentRead: true,
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `USER#${ownerSub}`,
          ":prefix": "CIRCLE#",
        },
      })
    );
    // Legacy email matches used random UUIDs. Only explicit requests and invite
    // redemptions use stable peer IDs. Preserve the address book without auto-linking.
    return (res.Items ?? []).map((i) => {
      const c=i.connection as CircleConnection;
      if (c.contactSub && /^conn-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(c.connectionId)) {
        return {...c,contactSub:undefined,status:"invited" as const,closeFriend:false};
      }
      return c;
    });
  }

  async putCircleConnection(connection: CircleConnection): Promise<CircleConnection> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `USER#${connection.ownerSub}`,
          SK: `CIRCLE#${connection.connectionId}`,
          entityType: "CIRCLE",
          connection,
        },
      })
    );
    return connection;
  }

  async updateCircleLabels(ownerSub: string, id: string, labels: Pick<CircleConnection, "relation" | "closeFriend">) {
    try {
      const result = await this.doc.send(new UpdateCommand({
        TableName: this.tableName, Key: { PK: "USER#" + ownerSub, SK: "CIRCLE#" + id },
        ConditionExpression: "attribute_exists(PK)",
        UpdateExpression: "SET #c.#r = :relation, #c.closeFriend = :close",
        ExpressionAttributeNames: { "#c": "connection", "#r": "relation" },
        ExpressionAttributeValues: { ":relation": labels.relation, ":close": !!labels.closeFriend },
        ReturnValues: "ALL_NEW",
      }));
      return result.Attributes!.connection as CircleConnection;
    } catch (err) {
      if ((err as Error).name === "ConditionalCheckFailedException") return null;
      throw err;
    }
  }

  async deleteCircleConnection(ownerSub: string, connectionId: string): Promise<boolean> {
    try {
      await this.doc.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: { PK: `USER#${ownerSub}`, SK: `CIRCLE#${connectionId}` },
          ConditionExpression: "attribute_exists(PK)",
        })
      );
      return true;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        return false;
      }
      throw err;
    }
  }

  // ---- v2 Spots, Ratings & Highlights ----

  async listRegionSpots(regionCode: string, category?: SpotCategory): Promise<Spot[]> {
    const items = await this.readPlaceRows("REGION#" + regionCode.trim().toUpperCase());
    return category ? items.filter(s => s.category === category) : items;
  }

  async listCatalogEntries(): Promise<Spot[]> {
    return this.readPlaceRows("CATALOG");
  }

  private async readPlaceRows(pk: string): Promise<Spot[]> {
    const items: Spot[] = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName, ConsistentRead: true, ExclusiveStartKey: cursor,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": pk, ":prefix": "SPOT#" },
      }));
      items.push(...(page.Items ?? []).map(item => item.spot as Spot));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return items;
  }

  // Keep a compact searchable override in the same transaction. Never scan private trip records.
  async saveCatalogSpot(spot: Spot, previous: Spot | null): Promise<Spot> {
    const SK = "SPOT#" + spot.id;
    const projection = { ...spot, authorSub: undefined, authorName: undefined, photoUrls: [] };
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: [
        { Put: {
          TableName: this.tableName,
          Item: { PK: "REGION#" + spot.regionCode, SK, GSI1PK: SK, GSI1SK: "META",
            entityType:"SPOT", regionCode:spot.regionCode, spotId:spot.id, category:spot.category, spot },
          ConditionExpression: previous ? "#value = :prior" : "attribute_not_exists(PK)",
          ...(previous ? {ExpressionAttributeNames:{"#value":"spot"}, ExpressionAttributeValues:{":prior":previous}} : {}),
        }},
        { Put: {TableName:this.tableName, Item:{PK:"CATALOG",SK,spot:projection}} },
      ] }));
    } catch (err) {
      if ((err as Error).name === "TransactionCanceledException") {
        throw new HttpError(409,"REVISION_CONFLICT","The place changed. Reload before saving.");
      }
      throw err;
    }
    return spot;
  }

  async getSpot(spotId: string): Promise<Spot | null> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `SPOT#${spotId}`,
          ":sk": "META",
        },
        Limit: 1,
      })
    );
    return (res.Items?.[0]?.spot as Spot | undefined) ?? null;
  }

  async putSpot(spot: Spot): Promise<Spot> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `REGION#${spot.regionCode}`,
          SK: `SPOT#${spot.id}`,
          GSI1PK: `SPOT#${spot.id}`,
          GSI1SK: "META",
          entityType: "SPOT",
          regionCode: spot.regionCode,
          spotId: spot.id,
          category: spot.category,
          spot,
        },
      })
    );
    return spot;
  }

  async materializeSpot(spot: Spot): Promise<Spot> {
    const existing = await this.getSpot(spot.id);
    if (existing) return existing;
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            PK: `REGION#${spot.regionCode}`,
            SK: `SPOT#${spot.id}`,
            GSI1PK: `SPOT#${spot.id}`,
            GSI1SK: "META",
            entityType: "SPOT",
            regionCode: spot.regionCode,
            spotId: spot.id,
            category: spot.category,
            spot,
          },
          ConditionExpression: "attribute_not_exists(PK)",
        })
      );
      return spot;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        const winner = await this.getSpot(spot.id);
        if (winner) return winner;
      }
      throw err;
    }
  }

  private async ensureMaterializedSpot(spotId: string, fallbackSpot?: Spot): Promise<Spot> {
    const existing = await this.getSpot(spotId);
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
      source: "amazon-location",
      mediaIds: [],
      catalogRevision: undefined,
      isCuratedStarter: false,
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
    const maxAttempts = 3;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const spot = await this.ensureMaterializedSpot(input.spotId, input.fallbackSpot);
      const ratingRes = await this.doc.send(
        new GetCommand({
          TableName: this.tableName,
          Key: { PK: `SPOT#${spot.id}`, SK: `RATING#${input.userSub}` },
        })
      );
      const existingRating = ratingRes.Item?.rating as number | undefined;
      const oldRating = typeof existingRating === "number" ? existingRating : 0;
      const isNewRating = existingRating === undefined;

      const nextSum = Math.max(0, spot.ratingSum - oldRating + input.rating);
      const nextCount = spot.ratingCount + (isNewRating ? 1 : 0);
      const nextAverage = nextCount > 0 ? Number((nextSum / nextCount).toFixed(2)) : 0;
      const nowIso = new Date().toISOString();

      try {
        await this.doc.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: this.tableName,
                  Item: {
                    PK: `SPOT#${spot.id}`,
                    SK: `RATING#${input.userSub}`,
                    entityType: "SPOT_RATING",
                    spotId: spot.id,
                    userSub: input.userSub,
                    rating: input.rating,
                    updatedAt: nowIso,
                  },
                  ...(isNewRating
                    ? { ConditionExpression: "attribute_not_exists(PK)" }
                    : {
                        ConditionExpression: "rating = :expectedRating",
                        ExpressionAttributeValues: { ":expectedRating": oldRating },
                      }),
                },
              },
              {
                Update: {
                  TableName: this.tableName,
                  Key: { PK: `REGION#${spot.regionCode}`, SK: `SPOT#${spot.id}` },
                  UpdateExpression:
                    "SET spot.ratingSum = :newSum, spot.ratingCount = :newCount, spot.averageRating = :newAvg",
                  ConditionExpression: "spot.ratingSum = :prevSum AND spot.ratingCount = :prevCount",
                  ExpressionAttributeValues: {
                    ":newSum": nextSum,
                    ":newCount": nextCount,
                    ":newAvg": nextAverage,
                    ":prevSum": spot.ratingSum,
                    ":prevCount": spot.ratingCount,
                  },
                },
              },
            ],
          })
        );
        return {
          ...spot,
          ratingSum: nextSum,
          ratingCount: nextCount,
          averageRating: nextAverage,
        };
      } catch (err: unknown) {
        if (
          (err as { name?: string })?.name === "TransactionCanceledException" &&
          attempt < maxAttempts - 1
        ) {
          continue;
        }
        throw err;
      }
    }
    throw new HttpError(409, "RATING_CONFLICT", "Could not record rating due to concurrent update.");
  }

  async toggleSpotHighlight(input: {
    spotId: string;
    userSub: string;
    fallbackSpot?: Spot;
  }): Promise<{ spot: Spot; highlighted: boolean }> {
    const maxAttempts = 3;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const spot = await this.ensureMaterializedSpot(input.spotId, input.fallbackSpot);
      const highlightRes = await this.doc.send(
        new GetCommand({
          TableName: this.tableName,
          Key: { PK: `SPOT#${spot.id}`, SK: `HIGHLIGHT#${input.userSub}` },
        })
      );
      const currentlyHighlighted = Boolean(highlightRes.Item);
      const nextHighlighted = !currentlyHighlighted;
      const nextCount = nextHighlighted
        ? spot.highlightCount + 1
        : Math.max(0, spot.highlightCount - 1);
      const nowIso = new Date().toISOString();

      try {
        await this.doc.send(
          new TransactWriteCommand({
            TransactItems: [
              currentlyHighlighted
                ? {
                    Delete: {
                      TableName: this.tableName,
                      Key: { PK: `SPOT#${spot.id}`, SK: `HIGHLIGHT#${input.userSub}` },
                      ConditionExpression: "attribute_exists(PK)",
                    },
                  }
                : {
                    Put: {
                      TableName: this.tableName,
                      Item: {
                        PK: `SPOT#${spot.id}`,
                        SK: `HIGHLIGHT#${input.userSub}`,
                        entityType: "SPOT_HIGHLIGHT",
                        spotId: spot.id,
                        userSub: input.userSub,
                        createdAt: nowIso,
                      },
                      ConditionExpression: "attribute_not_exists(PK)",
                    },
                  },
              {
                Update: {
                  TableName: this.tableName,
                  Key: { PK: `REGION#${spot.regionCode}`, SK: `SPOT#${spot.id}` },
                  UpdateExpression: "SET spot.highlightCount = :nextCount",
                  ConditionExpression: "spot.highlightCount = :prevCount",
                  ExpressionAttributeValues: {
                    ":nextCount": nextCount,
                    ":prevCount": spot.highlightCount,
                  },
                },
              },
            ],
          })
        );
        return {
          spot: {
            ...spot,
            highlightCount: nextCount,
            highlightedByUser: nextHighlighted,
          },
          highlighted: nextHighlighted,
        };
      } catch (err: unknown) {
        if (
          (err as { name?: string })?.name === "TransactionCanceledException" &&
          attempt < maxAttempts - 1
        ) {
          continue;
        }
        throw err;
      }
    }
    throw new HttpError(409, "HIGHLIGHT_CONFLICT", "Could not toggle highlight due to concurrent update.");
  }

  async listUserHighlightedSpotIds(userSub: string, spotIds: string[]): Promise<Set<string>> {
    const unique = [...new Set(spotIds.filter(Boolean))];
    const highlighted = new Set<string>();
    if (!userSub || unique.length === 0) return highlighted;

    for (let i = 0; i < unique.length; i += 100) {
      const chunk = unique.slice(i, i + 100);
      const res = await this.doc.send(
        new BatchGetCommand({
          RequestItems: {
            [this.tableName]: {
              Keys: chunk.map((spotId) => ({
                PK: `SPOT#${spotId}`,
                SK: `HIGHLIGHT#${userSub}`,
              })),
            },
          },
        })
      );
      for (const item of res.Responses?.[this.tableName] ?? []) {
        if (typeof item.spotId === "string") {
          highlighted.add(item.spotId);
        }
      }
    }
    return highlighted;
  }

  // ---- v2 Community Threads & Comments ----

  async getOrCreateAlbumId(tripId: string): Promise<string> {
    // Separate from META because saving a plan replaces the entire META item.
    const result = await this.doc.send(new UpdateCommand({
      TableName: this.tableName,
      Key: { PK: `TRIP#${tripId}`, SK: "ALBUM" },
      UpdateExpression: "SET albumId = if_not_exists(albumId, :id)",
      ExpressionAttributeValues: { ":id": crypto.randomUUID() },
      ReturnValues: "ALL_NEW",
    }));
    return result.Attributes!.albumId;
  }

  async hasThreadLike(threadId: string, userSub: string): Promise<boolean> {
    const result = await this.doc.send(new GetCommand({
      TableName: this.tableName,
      Key: { PK: `THREAD#${threadId}`, SK: `HELPFUL#${userSub}` },
      ConsistentRead: true,
    }));
    return Boolean(result.Item);
  }

  async listPhotoThreads(
    region: string, before: string | undefined, author: string | undefined,
    canRead: (thread: CommunityThread) => Promise<boolean>, limit: number, viewer?: string
  ): Promise<CommunityThread[]> {
    const threads: CommunityThread[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName,
        ConsistentRead: true,
        KeyConditionExpression: "PK = :region AND SK BETWEEN :prefix AND :until",
        ExpressionAttributeValues: {
          ":region": `REGION#${region}`, ":prefix": "THREAD#", ":until": `THREAD#${before ?? "~"}`,
          ":zero": 0, ":active": "active", ...(viewer ? { ":pending": "pending", ":viewer": viewer } : {}), ...(author ? { ":author": author } : {}),
        },
        ExpressionAttributeNames: { "#t": "thread" },
        FilterExpression: "size(#t.mediaIds) > :zero AND (attribute_not_exists(#t.moderationStatus) OR #t.moderationStatus = :active" +
          (viewer ? " OR (#t.moderationStatus = :pending AND #t.authorSub = :viewer)" : "") + ")" +
          (author ? " AND #t.authorSub = :author" : ""),
        ScanIndexForward: false,
        ExclusiveStartKey: start,
        Limit: 50,
      }));
      for (const item of page.Items ?? []) {
        if (item.SK !== `THREAD#${before}` && await canRead(item.thread)) threads.push(item.thread);
        if (threads.length >= limit) return threads;
      }
      start = page.LastEvaluatedKey;
    } while (start);
    return threads;
  }

  async listRegionThreads(regionCode: string): Promise<CommunityThread[]> {
    const normalized = regionCode.trim().toUpperCase();
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `REGION#${normalized}`,
          ":prefix": "THREAD#",
        },
        ScanIndexForward: false,
      })
    );
    return (res.Items ?? []).map((i) => i.thread as CommunityThread);
  }

  async getThread(threadId: string): Promise<CommunityThread | null> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `THREAD#${threadId}`,
          ":sk": "META",
        },
        Limit: 1,
      })
    );
    return (res.Items?.[0]?.thread as CommunityThread | undefined) ?? null;
  }

  async putThread(thread: CommunityThread): Promise<CommunityThread> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `REGION#${thread.regionCode}`,
          SK: `THREAD#${thread.createdAt}#${thread.id}`,
          GSI1PK: `THREAD#${thread.id}`,
          GSI1SK: "META",
          entityType: "THREAD",
          regionCode: thread.regionCode,
          threadId: thread.id,
          thread,
        },
      })
    );
    return thread;
  }

  async deleteThread(threadId: string): Promise<boolean> {
    const existing = await this.getThread(threadId);
    if (!existing) return false;
    await this.doc.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: {
          PK: `REGION#${existing.regionCode}`,
          SK: `THREAD#${existing.createdAt}#${existing.id}`,
        },
      })
    );
    // Best-effort cleanup of child comments, likes, and media records
    let cursor: Record<string, unknown> | undefined;
    do {
      const children = await this.doc.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": `THREAD#${threadId}` },
          ProjectionExpression: "PK, SK",
          ExclusiveStartKey: cursor,
        })
      );
      await Promise.all(
        (children.Items ?? []).map((item) =>
          this.doc
            .send(new DeleteCommand({ TableName: this.tableName, Key: { PK: item.PK, SK: item.SK } }))
            .catch(() => {})
        )
      );
      cursor = children.LastEvaluatedKey;
    } while (cursor);
    await Promise.all(
      (existing.mediaIds ?? []).map((mediaId) =>
        this.doc
          .send(new DeleteCommand({ TableName: this.tableName, Key: { PK: `MEDIA#${mediaId}`, SK: "META" } }))
          .catch(() => {})
      )
    );
    return true;
  }

  async isViewOnceConsumed(
    scope: "social" | "trip",
    targetId: string,
    mediaId: string,
    viewerSub: string
  ): Promise<boolean> {
    if (scope === "social") {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
          ExpressionAttributeValues: { ":pk": `ROOM#${targetId}`, ":prefix": "MSG#" },
          Limit: 100,
          ScanIndexForward: false,
          ConsistentRead: true,
        })
      );
      const msg = (res.Items ?? []).map((i) => i.message).find((m) => m?.mediaId === mediaId);
      return Boolean(msg?.viewOnce && Array.isArray(msg.viewedBy) && msg.viewedBy.includes(viewerSub));
    }
    const [chatRes, updates] = await Promise.all([
      this.doc.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
          ExpressionAttributeValues: { ":pk": `TRIP#${targetId}`, ":prefix": "CHAT#" },
          Limit: 100,
          ScanIndexForward: false,
          ConsistentRead: true,
        })
      ),
      this.listQuickUpdates(targetId),
    ]);
    const chatMsg = (chatRes.Items ?? []).map((i) => i.message as TripMessage | undefined).find((m) => m?.mediaId === mediaId);
    if (chatMsg?.viewOnce && chatMsg.viewedBy?.includes(viewerSub)) return true;
    const upd = updates.find((u) => u.mediaId === mediaId);
    return Boolean(upd?.viewOnce && upd.viewedBy?.includes(viewerSub));
  }

  async materializeThread(thread: CommunityThread): Promise<CommunityThread> {
    const existing = await this.getThread(thread.id);
    if (existing) return existing;
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            PK: `REGION#${thread.regionCode}`,
            SK: `THREAD#${thread.createdAt}#${thread.id}`,
            GSI1PK: `THREAD#${thread.id}`,
            GSI1SK: "META",
            entityType: "THREAD",
            regionCode: thread.regionCode,
            threadId: thread.id,
            thread,
          },
          ConditionExpression: "attribute_not_exists(PK)",
        })
      );
      return thread;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
        const winner = await this.getThread(thread.id);
        if (winner) return winner;
      }
      throw err;
    }
  }

  async listThreadComments(threadId: string): Promise<CommunityComment[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `THREAD#${threadId}`,
          ":prefix": "COMMENT#",
        },
        ScanIndexForward: true,
      })
    );
    return (res.Items ?? []).map((i) => i.comment as CommunityComment);
  }

  async addThreadComment(
    comment: CommunityComment,
    fallbackThread?: CommunityThread
  ): Promise<{ comment: CommunityComment; thread: CommunityThread }> {
    let thread = await this.getThread(comment.threadId);
    if (!thread) {
      const candidate = findSeededThread(comment.threadId) ?? fallbackThread;
      if (!candidate) {
        throw new HttpError(404, "THREAD_NOT_FOUND", `Thread not found: ${comment.threadId}`);
      }
      thread = await this.materializeThread(candidate);
    }

    const storedComment: CommunityComment = {
      ...comment,
      regionCode: thread.regionCode,
    };
    const nextCommentCount = thread.commentCount + (storedComment.moderationStatus === "pending" ? 0 : 1);

    await this.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tableName,
              Item: {
                PK: `THREAD#${thread.id}`,
                SK: `COMMENT#${storedComment.createdAt}#${storedComment.id}`,
                entityType: "COMMENT",
                threadId: thread.id,
                comment: storedComment,
              },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
          ...(storedComment.moderationStatus === "pending" ? [] : [{
            Update: {
              TableName: this.tableName,
              Key: {
                PK: `REGION#${thread.regionCode}`,
                SK: `THREAD#${thread.createdAt}#${thread.id}`,
              },
              UpdateExpression:
                "SET thread.commentCount = if_not_exists(thread.commentCount, :zero) + :one",
              ExpressionAttributeValues: {
                ":zero": 0,
                ":one": 1,
              },
            },
          }]),
        ],
      })
    );

    return {
      comment: storedComment,
      thread: { ...thread, commentCount: nextCommentCount },
    };
  }

  // ---- v2 Media Metadata ----

  async putMediaRecord(record: StoredMediaRecord): Promise<StoredMediaRecord> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `MEDIA#${record.mediaId}`,
          SK: "META",
          GSI1PK: `USER#${record.ownerSub}`,
          GSI1SK: `MEDIA#${record.createdAt}`,
          entityType: "MEDIA",
          record,
        },
      })
    );
    return record;
  }

  async getMediaRecord(mediaId: string): Promise<StoredMediaRecord | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `MEDIA#${mediaId}`, SK: "META" },
        ConsistentRead: true,
      })
    );
    return (res.Item?.record as StoredMediaRecord | undefined) ?? null;
  }

  // ---- Admin Control Portal, Reports & Immutable Audit Trail ----

  private async scanByEntityType<T>(entityType: string, mapper: (item: Record<string, unknown>) => T | undefined): Promise<T[]> {
    const results: T[] = [];
    let lastKey: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new ScanCommand({
          TableName: this.tableName,
          FilterExpression: "entityType = :et",
          ExpressionAttributeValues: { ":et": entityType },
          ExclusiveStartKey: lastKey,
          Limit: 200,
        })
      );
      for (const item of res.Items ?? []) {
        const mapped = mapper(item as Record<string, unknown>);
        if (mapped !== undefined) results.push(mapped);
      }
      lastKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (lastKey);
    return results;
  }

  async listAllProfiles(): Promise<UserProfile[]> {
    return this.scanByEntityType("PROFILE", (item) => item.profile as UserProfile | undefined);
  }

  async listProfilesPage(
    cursor: string | undefined,
    limit: number
  ): Promise<{ profiles: UserProfile[]; nextCursor?: string }> {
    const exclusiveStartKey = cursor ? (() => {
      try {
        const key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Record<string, unknown>;
        if (typeof key.PK !== "string" || typeof key.SK !== "string") throw new Error("invalid key");
        return key;
      } catch {
        throw new HttpError(400, "INVALID_CURSOR", "Invalid admin pagination cursor.");
      }
    })() : undefined;
    const response = await this.doc.send(new ScanCommand({
      TableName: this.tableName,
      FilterExpression: "entityType = :et",
      ExpressionAttributeValues: { ":et": "PROFILE" },
      ExclusiveStartKey: exclusiveStartKey,
      Limit: Math.min(Math.max(1, limit), 200),
    }));
    const next = response.LastEvaluatedKey as Record<string, unknown> | undefined;
    return {
      profiles: (response.Items ?? []).map(item => item.profile as UserProfile),
      ...(encodeCursor(next) ? { nextCursor: encodeCursor(next) } : {}),
    };
  }

  async listAllTrips(): Promise<Trip[]> {
    return this.scanByEntityType("TRIP", (item) => item.data as Trip | undefined);
  }

  async listAllSpots(): Promise<Spot[]> {
    return this.scanByEntityType("SPOT", (item) => item.spot as Spot | undefined);
  }

  async listAllThreads(): Promise<CommunityThread[]> {
    return this.scanByEntityType("THREAD", (item) => item.thread as CommunityThread | undefined);
  }

  async listTripDeletionStates(): Promise<TripDeletionState[]> {
    return this.scanByEntityType("DELETED_TRIP", item => {
      if (typeof item.PK !== "string" || !item.PK.startsWith("TRIP#")) return undefined;
      const state = item.deletionStatus;
      if (state !== "pending" && state !== "running" && state !== "retrying" && state !== "complete") return undefined;
      return {
        tripId: item.PK.slice("TRIP#".length),
        status: state,
        cleanupBatchCount: typeof item.cleanupBatchCount === "number" ? item.cleanupBatchCount : 0,
        ...(typeof item.deletedAt === "string" ? { deletedAt: item.deletedAt } : {}),
        ...(typeof item.lastErrorAt === "string" ? { lastErrorAt: item.lastErrorAt } : {}),
      };
    });
  }

  async listPendingChatMessages(): Promise<Array<{ tripId: string; message: TripMessage }>> {
    const rows = await this.scanByEntityType("CHAT", item => {
      if (typeof item.tripId !== "string" || !item.message || typeof item.message !== "object") return undefined;
      return { tripId: item.tripId, message: item.message as TripMessage };
    });
    return rows.filter(row => row.message.moderationStatus === "pending");
  }

  async listPendingComments(): Promise<CommunityComment[]> {
    const rows = await this.scanByEntityType("COMMENT", item => item.comment as CommunityComment | undefined);
    return rows.filter(comment => comment.moderationStatus === "pending");
  }

  async updateCommentModerationStatus(
    threadId: string,
    commentId: string,
    status: ContentStatus
  ): Promise<CommunityComment | null> {
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": `THREAD#${threadId}`, ":prefix": "COMMENT#" },
        ExclusiveStartKey: cursor,
        ConsistentRead: true,
      }));
      const row = (page.Items ?? []).find(item => (item.comment as CommunityComment | undefined)?.id === commentId);
      if (row) {
        const updated = { ...(row.comment as CommunityComment), moderationStatus: status };
        await this.doc.send(new PutCommand({
          TableName: this.tableName,
          Item: { ...row, comment: updated },
          ConditionExpression: "comment.id = :id",
          ExpressionAttributeValues: { ":id": commentId },
        }));
        return updated;
      }
      cursor = page.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (cursor);
    return null;
  }

  async updateChatMessageModerationStatus(
    tripId: string,
    messageId: string,
    status: "active" | "pending" | "hidden" | "removed"
  ): Promise<TripMessage | null> {
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": `TRIP#${tripId}`, ":prefix": "CHAT#" },
        ExclusiveStartKey: cursor,
        ConsistentRead: true,
      }));
      const row = (page.Items ?? []).find(item => (item.message as TripMessage | undefined)?.id === messageId);
      if (row) {
        const updated = { ...(row.message as TripMessage), moderationStatus: status };
        await this.doc.send(new PutCommand({
          TableName: this.tableName,
          Item: { ...row, message: updated },
          ConditionExpression: "message.id = :id",
          ExpressionAttributeValues: { ":id": messageId },
        }));
        return updated;
      }
      cursor = page.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (cursor);
    return null;
  }

  async updateSpotModerationStatus(spotId: string, status: ContentStatus): Promise<Spot | null> {
    let spot = await this.getSpot(spotId);
    if (!spot) {
      const seeded = findSeededSpot(spotId);
      if (!seeded) return null;
      spot = await this.materializeSpot(seeded);
    }
    const updated: Spot = { ...spot, moderationStatus: status };
    if (spot.source === "curated") {
      return this.saveCatalogSpot({...updated,catalogRevision:(spot.catalogRevision ?? 0)+1},spot);
    }
    await this.putSpot(updated);
    return updated;
  }

  async updateThreadModerationStatus(
    threadId: string,
    status: ContentStatus
  ): Promise<CommunityThread | null> {
    let thread = await this.getThread(threadId);
    if (!thread) {
      const seeded = findSeededThread(threadId);
      if (!seeded) return null;
      thread = await this.materializeThread(seeded);
    }
    const updated: CommunityThread = { ...thread, moderationStatus: status };
    await this.putThread(updated);
    return updated;
  }

  async putContentReport(report: ContentReport): Promise<ContentReport> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: "ADMIN#REPORTS",
          SK: `REPORT#${report.createdAt}#${report.reportId}`,
          GSI1PK: `REPORT#${report.reportId}`,
          GSI1SK: "META",
          entityType: "REPORT",
          reportId: report.reportId,
          report,
        },
      })
    );
    return report;
  }

  async getContentReport(reportId: string): Promise<ContentReport | null> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK = :sk",
        ExpressionAttributeValues: {
          ":pk": `REPORT#${reportId}`,
          ":sk": "META",
        },
        Limit: 1,
      })
    );
    return (res.Items?.[0]?.report as ContentReport | undefined) ?? null;
  }

  async listContentReports(): Promise<ContentReport[]> {
    const reports: ContentReport[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.listContentReportsPage(cursor, 200);
      reports.push(...page.reports);
      cursor = page.nextCursor;
    } while (cursor);
    return reports;
  }

  async listContentReportsPage(cursor: string | undefined, limit: number): Promise<{ reports: ContentReport[]; nextCursor?: string }> {
    const res = await this.doc.send(new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": "ADMIN#REPORTS", ":prefix": "REPORT#" },
      ScanIndexForward: false,
      Limit: Math.min(Math.max(1, limit), 200),
      ExclusiveStartKey: decodeCursor(cursor, "ADMIN#REPORTS"),
    }));
    const next = encodeCursor(res.LastEvaluatedKey as Record<string, unknown> | undefined);
    return {
      reports: (res.Items ?? []).map(item => item.report as ContentReport),
      ...(next ? { nextCursor: next } : {}),
    };
  }

  async updateContentReport(report: ContentReport): Promise<ContentReport> {
    return this.putContentReport(report);
  }

  async putAdminAudit(entry: AdminAuditEntry): Promise<AdminAuditEntry> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: "ADMIN#AUDIT",
          SK: `AUDIT#${entry.createdAt}#${entry.auditId}`,
          entityType: "ADMIN_AUDIT",
          entry,
        },
      })
    );
    return entry;
  }

  async listAdminAudits(limit = 100): Promise<AdminAuditEntry[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": "ADMIN#AUDIT",
          ":prefix": "AUDIT#",
        },
        ScanIndexForward: false,
        Limit: limit,
      })
    );
    return (res.Items ?? []).map((i) => i.entry as AdminAuditEntry);
  }

  async listAdminAuditsPage(cursor: string | undefined, limit: number): Promise<{ audits: AdminAuditEntry[]; nextCursor?: string }> {
    const res = await this.doc.send(new QueryCommand({
      TableName: this.tableName,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": "ADMIN#AUDIT", ":prefix": "AUDIT#" },
      ScanIndexForward: false,
      Limit: Math.min(Math.max(1, limit), 200),
      ExclusiveStartKey: decodeCursor(cursor, "ADMIN#AUDIT"),
    }));
    const next = encodeCursor(res.LastEvaluatedKey as Record<string, unknown> | undefined);
    return {
      audits: (res.Items ?? []).map(item => item.entry as AdminAuditEntry),
      ...(next ? { nextCursor: next } : {}),
    };
  }

  async voteOnMessagePoll(
    tripId: string,
    messageId: string,
    optionId: string,
    userSub: string
  ): Promise<TripMessage | null> {
    const PK = "TRIP#" + tripId;
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :trip AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":trip": PK, ":prefix": "CHAT#" },
        Limit: 60,
        ScanIndexForward: false,
        ConsistentRead: true,
      })
    );
    const row = (res.Items ?? []).find((r) => (r.message as TripMessage | undefined)?.id === messageId);
    if (!row) return null;
    const msg = row.message as TripMessage;
    if (!msg.toolPayload || msg.toolPayload.type !== "poll") return null;

    const updatedOptions = msg.toolPayload.options.map((opt) => {
      if (opt.id !== optionId) return opt;
      const hasVoted = opt.votes.includes(userSub);
      return {
        ...opt,
        votes: hasVoted ? opt.votes.filter((v) => v !== userSub) : [...opt.votes, userSub],
      };
    });
    const updatedMsg: TripMessage = {
      ...msg,
      toolPayload: { ...msg.toolPayload, options: updatedOptions },
    };
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: { ...row, message: updatedMsg },
      })
    );
    return updatedMsg;
  }

  async toggleMessageReaction(
    tripId: string,
    messageId: string,
    reaction: ChatReactionKey,
    userSub: string
  ): Promise<TripMessage | null> {
    const PK = "TRIP#" + tripId;
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :trip AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":trip": PK, ":prefix": "CHAT#" },
        Limit: 100,
        ScanIndexForward: false,
        ConsistentRead: true,
      })
    );
    const row = (res.Items ?? []).find((r) => (r.message as TripMessage | undefined)?.id === messageId);
    if (!row) return null;
    const msg = row.message as TripMessage;
    const updatedMsg: TripMessage = {
      ...msg,
      reactions: applyReactionToggle(msg.reactions, reaction, userSub),
    };
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: { ...row, message: updatedMsg },
      })
    );
    return updatedMsg;
  }

  async markMessageViewed(
    tripId: string,
    messageId: string,
    userSub: string
  ): Promise<TripMessage | null> {
    const PK = "TRIP#" + tripId;
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :trip AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":trip": PK, ":prefix": "CHAT#" },
        Limit: 100,
        ScanIndexForward: false,
        ConsistentRead: true,
      })
    );
    const row = (res.Items ?? []).find((r) => (r.message as TripMessage | undefined)?.id === messageId);
    if (!row) return null;
    const msg = row.message as TripMessage;
    const viewedBy = [...new Set([...(msg.viewedBy ?? []), userSub])];
    const updatedMsg: TripMessage = { ...msg, viewedBy };
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: { ...row, message: updatedMsg },
      })
    );
    return updatedMsg;
  }

  async getConversationTurns(tripId: string, userSub: string): Promise<ConversationTurn[]> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `CONV#${tripId}#${userSub}`, SK: "META" },
        ConsistentRead: true,
      })
    );
    return (res.Item?.turns as ConversationTurn[] | undefined) ?? [];
  }

  async appendConversationTurns(
    tripId: string,
    userSub: string,
    turns: ConversationTurn[],
    reset = false
  ): Promise<void> {
    const existing = reset ? [] : await this.getConversationTurns(tripId, userSub);
    const merged = [...existing, ...turns].slice(-12);
    const expiresAt = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `CONV#${tripId}#${userSub}`,
          SK: "META",
          entityType: "CONVERSATION",
          turns: merged,
          expiresAt,
          updatedAt: new Date().toISOString(),
        },
      })
    );
  }

  async toggleThreadHelpful(input: {
    threadId: string;
    userSub: string;
    fallbackThread?: CommunityThread;
  }): Promise<{ thread: CommunityThread; helpful: boolean }> {
    let thread = await this.getThread(input.threadId);
    if (!thread && input.fallbackThread) {
      thread = await this.materializeThread(input.fallbackThread);
    }
    if (!thread) {
      throw new Error("THREAD_NOT_FOUND");
    }
    const key = { PK: `THREAD#${thread.id}`, SK: `HELPFUL#${input.userSub}` };
    const existing = await this.doc.send(
      new GetCommand({ TableName: this.tableName, Key: key, ConsistentRead: true })
    );
    const helpful = !existing.Item;
    const threadKey = { PK: `REGION#${thread.regionCode}`, SK: `THREAD#${thread.createdAt}#${thread.id}` };
    try {
      await this.doc.send(new TransactWriteCommand({
        TransactItems: [
          helpful ? { Put: {
            TableName: this.tableName,
            Item: { ...key, entityType: "THREAD_HELPFUL", createdAt: new Date().toISOString() },
            ConditionExpression: "attribute_not_exists(PK)",
          } } : { Delete: {
            TableName: this.tableName, Key: key, ConditionExpression: "attribute_exists(PK)",
          } },
          { Update: {
            TableName: this.tableName, Key: threadKey,
            UpdateExpression: "SET #t.likeCount = if_not_exists(#t.likeCount, :zero) + :delta",
            ExpressionAttributeNames: { "#t": "thread" },
            ExpressionAttributeValues: { ":zero": 0, ":delta": helpful ? 1 : -1 },
          } },
        ],
      }));
    } catch (error) {
      if (error instanceof Error && error.name === "TransactionCanceledException") {
        throw new HttpError(409, "LIKE_CONFLICT", "Please refresh and retry your like.");
      }
      throw error;
    }
    const current = await this.doc.send(new GetCommand({
      TableName: this.tableName, Key: threadKey, ConsistentRead: true,
    }));
    return { thread: current.Item?.thread ?? thread, helpful };
  }

  async getRegionPoster(regionCode: string): Promise<RegionPosterOverride | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `REGION#${regionCode}`, SK: "POSTER" },
        ConsistentRead: true,
      })
    );
    return (res.Item?.poster as RegionPosterOverride | undefined) ?? null;
  }

  async listRegionPosters(): Promise<RegionPosterOverride[]> {
    return this.scanByEntityType(
      "REGION_POSTER",
      (item) => item.poster as RegionPosterOverride | undefined
    );
  }

  async putRegionPoster(override: RegionPosterOverride): Promise<RegionPosterOverride> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `REGION#${override.regionCode}`,
          SK: "POSTER",
          entityType: "REGION_POSTER",
          poster: override,
          updatedAt: override.updatedAt,
        },
      })
    );
    return override;
  }

  async getCachedPlaceEnrichment(cacheKey: string): Promise<EnrichPlaceResponse | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `ENRICH#${cacheKey}`, SK: "CACHE" },
      })
    );
    const expiresAt = typeof res.Item?.expiresAt === "number" ? res.Item.expiresAt : typeof res.Item?.ttl === "number" ? res.Item.ttl : 0;
    if (!res.Item?.data || (expiresAt > 0 && expiresAt < Math.floor(Date.now() / 1000))) {
      return null;
    }
    return res.Item.data as EnrichPlaceResponse;
  }

  async putCachedPlaceEnrichment(
    cacheKey: string,
    response: EnrichPlaceResponse,
    ttlSeconds = 7 * 24 * 3600
  ): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `ENRICH#${cacheKey}`,
          SK: "CACHE",
          entityType: "PLACE_ENRICH_CACHE",
          data: response,
          expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
          updatedAt: new Date().toISOString(),
        },
      })
    );
  }
}

let cachedRepo: DynamoTripRepository | null = null;
export function defaultRepo(): DynamoTripRepository {
  if (!cachedRepo) {
    const tableName = process.env.TABLE_NAME ?? "JaauKyaTable";
    cachedRepo = new DynamoTripRepository(tableName);
  }
  return cachedRepo;
}
