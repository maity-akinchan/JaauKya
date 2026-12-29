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

export class DynamoCommunityStore {
  constructor(
    private readonly doc: DynamoDocClient,
    private readonly tableName: string,
    private readonly listQuickUpdatesFn: (tripId: string) => Promise<StoredQuickUpdate[]>
  ) {}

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
      this.listQuickUpdatesFn(targetId),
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
}
