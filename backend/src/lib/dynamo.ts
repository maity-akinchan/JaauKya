import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { Feedback, Trip, Version } from "@jaaukya/shared";
import { HttpError } from "./http.js";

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

export interface TripRepositoryPort {
  getTrip(tripId: string): Promise<Trip | null>;
  listTravelerTripIds(userSub: string): Promise<string[]>;
  listParentGrants(parentSub: string): Promise<ParentGrant[]>;
  getMemberGrant(tripId: string, userSub: string): Promise<MemberGrant | null>;
  getParentGrant(tripId: string, parentSub: string): Promise<ParentGrant | null>;
  createTrip(trip: Trip, owner: MemberGrant): Promise<Trip>;
  saveTripOptimistic(trip: Trip, expectedRevision: number): Promise<Trip>;
  deleteTrip(tripId: string): Promise<void>;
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

const padVersion = (n: number) => String(n).padStart(5, "0");

export class DynamoTripRepository implements TripRepositoryPort {
  private readonly doc: DynamoDBDocumentClient;

  constructor(
    private readonly tableName: string,
    client: DynamoDBClient = new DynamoDBClient({})
  ) {
    this.doc = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  async getTrip(tripId: string): Promise<Trip | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: "META" },
      })
    );
    return (res.Item?.data as Trip | undefined) ?? null;
  }

  async listTravelerTripIds(userSub: string): Promise<string[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `USER#${userSub}`,
          ":prefix": "TRIP#",
        },
      })
    );
    return (res.Items ?? []).map((item) => String(item.tripId));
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
    return (res.Items ?? [])
      .map((item) => item.grant as ParentGrant)
      .filter((g) => g && !g.revoked);
  }

  async getMemberGrant(tripId: string, userSub: string): Promise<MemberGrant | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `MEMBER#${userSub}` },
      })
    );
    return (res.Item?.grant as MemberGrant | undefined) ?? null;
  }

  async getParentGrant(tripId: string, parentSub: string): Promise<ParentGrant | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `PARENT#${parentSub}` },
      })
    );
    return (res.Item?.grant as ParentGrant | undefined) ?? null;
  }

  async createTrip(trip: Trip, owner: MemberGrant): Promise<Trip> {
    const initial: Trip = { ...trip, revision: 1 };
    await this.doc.send(
      new TransactWriteCommand({
        TransactItems: [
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
        ],
      })
    );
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
      new DeleteCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: "META" },
      })
    );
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
    await this.doc.send(new TransactWriteCommand({ TransactItems: items }));
  }

  async getFamilyVersion(tripId: string, versionNumber: number): Promise<Version | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `VERSION#${padVersion(versionNumber)}` },
      })
    );
    return (res.Item?.version as Version | undefined) ?? null;
  }

  async listFamilyVersions(tripId: string): Promise<Version[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `TRIP#${tripId}`,
          ":prefix": "VERSION#",
        },
      })
    );
    return (res.Items ?? []).map((i) => i.version as Version);
  }

  async appendFeedback(tripId: string, versionNumber: number, feedback: Feedback): Promise<void> {
    const existing = await this.getFamilyVersion(tripId, versionNumber);
    if (!existing) throw new HttpError(404, "VERSION_NOT_FOUND", "Family version not found.");
    if (existing.revoked) {
      throw new HttpError(403, "VERSION_REVOKED", "This shared proposal has been revoked.");
    }
    const updated: Version = {
      ...existing,
      feedback: [...existing.feedback, feedback],
    };
    await this.doc.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `VERSION#${padVersion(versionNumber)}` },
        UpdateExpression: "SET version = :v",
        ConditionExpression: "version.revoked = :false",
        ExpressionAttributeValues: { ":v": updated, ":false": false },
      })
    );
  }

  async revokeFamilyVersion(
    tripId: string,
    versionNumber: number,
    parentSub?: string
  ): Promise<void> {
    const existing = await this.getFamilyVersion(tripId, versionNumber);
    if (!existing) throw new HttpError(404, "VERSION_NOT_FOUND", "Family version not found.");
    await this.doc.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: { PK: `TRIP#${tripId}`, SK: `VERSION#${padVersion(versionNumber)}` },
        UpdateExpression: "SET version.revoked = :true",
        ExpressionAttributeValues: { ":true": true },
      })
    );
    if (parentSub) {
      const grant = await this.getParentGrant(tripId, parentSub);
      if (grant) {
        await this.doc.send(
          new PutCommand({
            TableName: this.tableName,
            Item: {
              PK: `TRIP#${tripId}`,
              SK: `PARENT#${parentSub}`,
              GSI1PK: `USER#${parentSub}`,
              GSI1SK: `PARENT_TRIP#${tripId}`,
              entityType: "PARENT_GRANT",
              tripId,
              grant: { ...grant, revoked: true, updatedAt: new Date().toISOString() },
            },
          })
        );
      }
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
}

let cachedRepo: TripRepositoryPort | null = null;
export function defaultRepo(): TripRepositoryPort {
  if (!cachedRepo) {
    const tableName = process.env.TABLE_NAME ?? "JaauKyaTable";
    cachedRepo = new DynamoTripRepository(tableName);
  }
  return cachedRepo;
}
