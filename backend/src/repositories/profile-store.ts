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

import type { DynamoDocClient } from "./base.js";

export class DynamoProfileStore {
  constructor(
    private readonly doc: DynamoDocClient,
    private readonly tableName: string
  ) {}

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
}
