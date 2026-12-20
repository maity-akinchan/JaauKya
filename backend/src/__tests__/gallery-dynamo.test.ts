import { randomUUID } from "node:crypto";
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SEEDED_COMMUNITY_THREADS } from "@jaaukya/shared";
import { expect, it } from "vitest";
import { DynamoTripRepository } from "../lib/dynamo.js";

const port = Number(process.env.DYNAMODB_LOCAL_PORT);
it.skipIf(!port)("orders photo posts by cursor and persists each viewer's like atomically", async () => {
  const client = new DynamoDBClient({
    endpoint: `http://127.0.0.1:${port}`,
    region: "ap-south-1",
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
  const TableName = "gallery-test-" + randomUUID();
  const keys = (prefix: string) => [
    { AttributeName: prefix + "PK", KeyType: "HASH" as const },
    { AttributeName: prefix + "SK", KeyType: "RANGE" as const },
  ];
  await client.send(new CreateTableCommand({
    TableName,
    BillingMode: "PAY_PER_REQUEST",
    AttributeDefinitions: [...keys(""), ...keys("GSI1")].map(({ AttributeName }) =>
      ({ AttributeName, AttributeType: "S" as const })),
    KeySchema: keys(""),
    GlobalSecondaryIndexes: [{ IndexName: "GSI1", KeySchema: keys("GSI1"), Projection: { ProjectionType: "ALL" } }],
  }));
  try {
    const repo = new DynamoTripRepository(TableName, client);
    const album = await repo.getOrCreateAlbumId("my-trip");
    expect(album).not.toContain("my-trip");
    expect(await repo.getOrCreateAlbumId("my-trip")).toBe(album);
    expect(await repo.getOrCreateAlbumId("other-trip")).not.toBe(album);
    const post = { ...SEEDED_COMMUNITY_THREADS[0], mediaIds: ["photo"], likeCount: 0 };
    for (const id of ["a","b","c"]) await repo.putThread({ ...post, id });
    await repo.putThread({ ...post, id: "d", mediaIds: [] });
    await repo.putThread({ ...post, id: "e", moderationStatus: "hidden" });
    const page = await repo.listPhotoThreads(post.regionCode, undefined, post.authorSub, async t => t.id !== "c", 1);
    expect(page.map(t => t.id)).toEqual(["b"]);
    const more = await repo.listPhotoThreads(post.regionCode, post.createdAt + "#b", undefined, async () => true, 1);
    expect(more.map(t => t.id)).toEqual(["a"]);
    const toggle = (userSub: string) => repo.toggleThreadHelpful({ threadId: "b", userSub });
    await Promise.all([toggle("alice"), toggle("bob")]);
    expect((await repo.getThread("b"))?.likeCount).toBe(2);
    expect(await repo.hasThreadLike("b","bob")).toBe(true);
    expect((await toggle("bob")).thread.likeCount).toBe(1);
    expect(await repo.hasThreadLike("b","bob")).toBe(false);
  } finally {
    await client.send(new DeleteTableCommand({ TableName }));
    client.destroy();
  }
}, 20000);
