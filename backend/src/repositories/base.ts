import { DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import type { StoredMediaRecord } from "./types.js";

export type DynamoDocClient = Pick<DynamoDBDocumentClient, "send">;

export class DynamoBaseStore {
  constructor(
    protected readonly doc: DynamoDocClient,
    protected readonly tableName: string
  ) {}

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

  protected async scanByEntityType<T>(entityType: string, mapper: (item: Record<string, unknown>) => T | undefined): Promise<T[]> {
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
}
