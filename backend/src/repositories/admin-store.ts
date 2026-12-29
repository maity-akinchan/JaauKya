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

const decodeCursor = decodePkCursor;

import { DynamoBaseStore, type DynamoDocClient } from "./base.js";
import type { DynamoCommunityStore } from "./community-store.js";
import type { DynamoSpotStore } from "./spot-store.js";

export class DynamoAdminStore extends DynamoBaseStore {
  constructor(
    doc: DynamoDocClient,
    tableName: string,
    private readonly spots: DynamoSpotStore,
    private readonly community: DynamoCommunityStore
  ) {
    super(doc, tableName);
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
    let spot = await this.spots.getSpot(spotId);
    if (!spot) {
      const seeded = findSeededSpot(spotId);
      if (!seeded) return null;
      spot = await this.spots.materializeSpot(seeded);
    }
    const updated: Spot = { ...spot, moderationStatus: status };
    if (spot.source === "curated") {
      return this.spots.saveCatalogSpot({...updated,catalogRevision:(spot.catalogRevision ?? 0)+1},spot);
    }
    await this.spots.putSpot(updated);
    return updated;
  }

  async updateThreadModerationStatus(
    threadId: string,
    status: ContentStatus
  ): Promise<CommunityThread | null> {
    let thread = await this.community.getThread(threadId);
    if (!thread) {
      const seeded = findSeededThread(threadId);
      if (!seeded) return null;
      thread = await this.community.materializeThread(seeded);
    }
    const updated: CommunityThread = { ...thread, moderationStatus: status };
    await this.community.putThread(updated);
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
}
