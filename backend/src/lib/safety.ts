import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import type { SafetySharing, SafetyLocation, SafetyCheckIn } from "@jaaukya/shared";
import { HttpError } from "./http.js";

export interface StoredSafetySharing {
  ownerSub: string;
  version: string;
  expiresAt: number;
  sharing: SafetySharing;
  // Only the last position is kept. Changing consent deletes it.
  location?: SafetyLocation;
}
export interface StoredSafetyCheckIn {
  checkIn: SafetyCheckIn;
  guardianSubs: string[];
}
export interface SafetyRepositoryPort {
  setSharing(tripId: string, userSub: string, row?: StoredSafetySharing): Promise<void>;
  getSharing(tripId: string, userSub: string): Promise<StoredSafetySharing | null>;
  listSharing(tripId: string): Promise<StoredSafetySharing[]>;
  setLocation(tripId: string, userSub: string, version: string, location: SafetyLocation, now: number): Promise<void>;
  addCheckIn(tripId: string, row: StoredSafetyCheckIn): Promise<void>;
  listCheckIns(tripId: string): Promise<StoredSafetyCheckIn[]>;
}

const key = (tripId: string, userSub: string) => ({ PK: "TRIP#" + tripId, SK: "SAFETY#" + userSub });
function isConflict(err: unknown): boolean {
  const name = (err as { name?: string })?.name;
  return name === "TransactionCanceledException" || name === "ConditionalCheckFailedException";
}

export class DynamoSafetyRepository implements SafetyRepositoryPort {
  private readonly doc: DynamoDBDocumentClient;
  constructor(private readonly tableName: string = process.env.TABLE_NAME ?? "JaauKyaTable",
    client = new DynamoDBClient({})) {
    this.doc = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
  }
  private membershipChecks(tripId: string, userSub: string) {
    const PK = "TRIP#" + tripId;
    return [
      { ConditionCheck: { TableName: this.tableName, Key: { PK, SK: "META" }, ConditionExpression: "attribute_exists(revision)" } },
      { ConditionCheck: { TableName: this.tableName, Key: { PK, SK: "MEMBER#" + userSub }, ConditionExpression: "attribute_exists(PK)" } },
    ];
  }
  async setSharing(tripId: string, userSub: string, row?: StoredSafetySharing): Promise<void> {
    const TableName = this.tableName;
    const Key = key(tripId, userSub);
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: [
        ...this.membershipChecks(tripId, userSub),
        row ? { Put: { TableName, Item: { ...Key, entityType: "SAFETY_SHARING", ...row } } } :
          { Delete: { TableName, Key } },
      ] }));
    } catch (err) {
      if (isConflict(err)) throw new HttpError(403, "ACCESS_DENIED", "Trip membership changed. Refresh and try again.");
      throw err;
    }
  }
  async getSharing(tripId: string, userSub: string): Promise<StoredSafetySharing | null> {
    const result = await this.doc.send(new GetCommand({ TableName: this.tableName, Key: key(tripId, userSub), ConsistentRead: true }));
    return (result.Item as unknown as StoredSafetySharing) ?? null;
  }
  async listSharing(tripId: string): Promise<StoredSafetySharing[]> {
    const rows: StoredSafetySharing[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const page = await this.doc.send(new QueryCommand({
        TableName: this.tableName, ConsistentRead: true,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": key(tripId, "").PK, ":prefix": "SAFETY#" },
        ExclusiveStartKey,
      }));
      rows.push(...(page.Items ?? []).map(row => row as unknown as StoredSafetySharing));
      ExclusiveStartKey = page.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return rows;
  }
  async setLocation(tripId: string, userSub: string, version: string, location: SafetyLocation, now: number): Promise<void> {
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: [
        ...this.membershipChecks(tripId, userSub),
        { Update: {
          TableName: this.tableName, Key: key(tripId, userSub),
          ConditionExpression: "#version = :version AND expiresAt > :now AND (attribute_not_exists(#location) OR #location.observedAt <= :observed)",
          UpdateExpression: "SET #location = :location",
          ExpressionAttributeNames: { "#version": "version", "#location": "location" },
          ExpressionAttributeValues: { ":version": version, ":now": now, ":observed": location.observedAt, ":location": location },
        } },
      ] }));
    } catch (err) {
      if (isConflict(err)) throw new HttpError(409, "SHARING_CHANGED", "Location sharing changed or expired. Check your settings.");
      throw err;
    }
  }
  async addCheckIn(tripId: string, row: StoredSafetyCheckIn): Promise<void> {
    const c = row.checkIn;
    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: [
        ...this.membershipChecks(tripId, c.userSub),
        { Put: {
          TableName: this.tableName,
          Item: { PK: "TRIP#" + tripId, SK: "CHECKIN#" + c.createdAt + "#" + c.id, entityType: "SAFETY_CHECKIN", ...row, expiresAt: Math.floor(Date.now() / 1000) + 30 * 86400 },
        } },
      ] }));
    } catch (err) {
      if (isConflict(err)) throw new HttpError(403, "ACCESS_DENIED", "Trip membership changed. Refresh and try again.");
      throw err;
    }
  }
  async listCheckIns(tripId: string): Promise<StoredSafetyCheckIn[]> {
    const page = await this.doc.send(new QueryCommand({
      TableName: this.tableName, ConsistentRead: true,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": "TRIP#" + tripId, ":prefix": "CHECKIN#" },
      Limit: 100, ScanIndexForward: false,
    }));
    // TTL is eventually consistent; expired records are never returned.
    const now = Math.floor(Date.now() / 1000);
    return (page.Items ?? []).filter(row => Number(row.expiresAt) > now).map(row => row as unknown as StoredSafetyCheckIn);
  }
}
