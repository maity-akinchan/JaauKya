import { randomUUID } from "node:crypto";
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { expect, it } from "vitest";
import { DynamoTripRepository } from "../lib/dynamo.js";

// Test real conditional-write semantics on a disposable local table only.
const port = Number(process.env.DYNAMODB_LOCAL_PORT);
it.skipIf(!port)("permits one concurrent view-once open per viewer in DynamoDB", async () => {
  const client = new DynamoDBClient({
    endpoint: `http://127.0.0.1:${port}`,
    region: "ap-south-1",
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
  const TableName = "media-view-test-" + randomUUID();
  await client.send(new CreateTableCommand({
    TableName,
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [
      { AttributeName: "PK", AttributeType: "S" },
      { AttributeName: "SK", AttributeType: "S" },
    ],
    KeySchema: [
      { AttributeName: "PK", KeyType: "HASH" },
      { AttributeName: "SK", KeyType: "RANGE" },
    ],
  }));
  try {
    const repo = new DynamoTripRepository(TableName, client);
    const photo = "med-" + randomUUID();
    const otherPhoto = "med-" + randomUUID();
    expect(await repo.hasOpenedMedia(photo, "first")).toBe(false);
    const claims = await Promise.all(Array.from({ length: 8 }, () => repo.consumeMediaView(photo, "first")));
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await repo.hasOpenedMedia(photo, "first")).toBe(true);
    expect(await repo.hasOpenedMedia(photo, "second")).toBe(false);
    expect(await repo.consumeMediaView(photo, "second")).toBe(true);
    expect(await repo.consumeMediaView(otherPhoto, "first")).toBe(true);
    expect(await repo.consumeMediaView(photo, "first")).toBe(false);
  } finally {
    await client.send(new DeleteTableCommand({ TableName }));
    client.destroy();
  }
}, 20_000);
