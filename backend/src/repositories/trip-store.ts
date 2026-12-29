import crypto from "node:crypto";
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
  type ChatReactionKey,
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
import { alertItem, noBlockChecks } from "../services/circle.js";
import { assertValidRegionCode, HttpError } from "../lib/http.js";
import {
  decodePkCursor,
  encodeCursor,
  findSeededSpot,
  findSeededThread,
  padVersion,
  readVersion,
} from "./helpers.js";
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

import type { CircleStore } from "../services/circle.js";
import type { DynamoDocClient } from "./base.js";

export class DynamoTripStore {
  constructor(
    private readonly doc: DynamoDocClient,
    private readonly tableName: string,
    private readonly circleStore: CircleStore
  ) {}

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
}
