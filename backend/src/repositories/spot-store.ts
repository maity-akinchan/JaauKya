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

import { DynamoBaseStore, type DynamoDocClient } from "./base.js";

export class DynamoSpotStore extends DynamoBaseStore {
  constructor(doc: DynamoDocClient, tableName: string) {
    super(doc, tableName);
  }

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
