#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";

const tableName = process.env.TABLE_NAME || "JaauKyaTable";
if (!process.argv.includes("--confirm-wipe")) {
  console.error("Refusing to wipe DynamoDB without --confirm-wipe flag.");
  process.exit(1);
}

const seedsPath = path.resolve(process.cwd(), "shared/dist/jaaukya_seeds.json");
const seeds = JSON.parse(fs.readFileSync(seedsPath, "utf8"));
const regionCodes = new Set((seeds.regions ?? []).map((r) => r.code));
const badSpots = (seeds.spots ?? []).filter(
  (s) => !regionCodes.has(s.regionCode) || !s.coordinates || typeof s.coordinates.lat !== "number" || typeof s.coordinates.lng !== "number"
);
if (badSpots.length > 0) {
  console.error(`Seed integrity check failed: ${badSpots.length} invalid spots.`);
  process.exit(1);
}

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

async function wipeAll() {
  let deleted = 0;
  let lastKey;
  do {
    const page = await doc.send(
      new ScanCommand({
        TableName: tableName,
        ProjectionExpression: "PK, SK",
        ExclusiveStartKey: lastKey,
      })
    );
    const items = page.Items ?? [];
    for (let i = 0; i < items.length; i += 25) {
      const chunk = items.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } }));
      if (chunk.length > 0) {
        await doc.send(new BatchWriteCommand({ RequestItems: { [tableName]: chunk } }));
        deleted += chunk.length;
      }
    }
    lastKey = page.LastEvaluatedKey;
  } while (lastKey);
  console.log(`Deleted ${deleted} items from ${tableName}.`);
}

async function seedSpots() {
  let written = 0;
  const spots = seeds.spots ?? [];
  for (let i = 0; i < spots.length; i += 25) {
    const chunk = spots.slice(i, i + 25).map((spot) => {
      const sk = `SPOT#${spot.id}`;
      return {
        PutRequest: {
          Item: {
            PK: `REGION#${spot.regionCode}`,
            SK: sk,
            GSI1PK: sk,
            GSI1SK: "META",
            entityType: "SPOT",
            spot,
          },
        },
      };
    });
    if (chunk.length > 0) {
      await doc.send(new BatchWriteCommand({ RequestItems: { [tableName]: chunk } }));
      written += chunk.length;
    }
  }
  console.log(`Seeded ${written} verified spots into ${tableName}.`);
}

await wipeAll();
await seedSpots();
