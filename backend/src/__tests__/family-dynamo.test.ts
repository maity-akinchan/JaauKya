import { randomUUID } from "node:crypto";
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { type CircleConnection, SEEDED_SPOTS, createSampleManaliTrip, projectFamilyVersion } from "@jaaukya/shared";
import { expect, it } from "vitest";
import { DynamoTripRepository } from "../lib/dynamo.js";

// Only use a disposable table on loopback. No cloud credentials are needed.
const port = Number(process.env.DYNAMODB_LOCAL_PORT);
it.skipIf(!port)("persists family versions and concurrent replies atomically", async () => {
  const client = new DynamoDBClient({
    endpoint: `http://127.0.0.1:${port}`,
    region: "ap-south-1",
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
  const TableName = "family-test-" + randomUUID();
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
    const place = {...SEEDED_SPOTS[0],catalogRevision:1,mediaIds:["first"]};
    await repo.saveCatalogSpot(place,null);
    const [existing] = await repo.listRegionSpots(place.regionCode);
    await repo.saveCatalogSpot({...existing,catalogRevision:2,mediaIds:["replacement"]},existing);
    await expect(repo.saveCatalogSpot(place,existing)).rejects.toMatchObject({statusCode:409});
    expect((await repo.listCatalogEntries())[0].mediaIds).toEqual(["replacement"]);
    const invite = { ownerSub: "inviter", expiresAt: Math.floor(Date.now() / 1000) + 100 };
    await repo.createCircleInvite("test-digest", invite);
    expect(await repo.getCircleInvite("test-digest")).toEqual(invite);
    const connect = (ownerSub: string, contactSub: string): CircleConnection => ({
      ownerSub, contactSub, connectionId: "connection-" + contactSub, displayName: contactSub,
      email: contactSub + "@example.com", relation: "friend", role: "traveler", status: "active", createdAt: new Date().toISOString(),
    });
    const forward = connect("inviter", "recipient"), back = connect("recipient", "inviter");
    const claims = await Promise.all([repo.redeemCircleInvite("test-digest", invite, forward, back),
      repo.redeemCircleInvite("test-digest", invite, connect("inviter", "other"), connect("other", "inviter"))]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await repo.getCircleInvite("test-digest")).toBeNull();
    expect(await repo.listCircleConnections("inviter")).toHaveLength(1);
    const [saved] = await repo.listCircleConnections("inviter");
    const labels = { relation: "friend" as const, closeFriend: true };
    expect(await repo.updateCircleLabels("outsider", saved.connectionId, labels)).toBeNull();
    expect(await repo.updateCircleLabels("inviter", saved.connectionId, labels)).toMatchObject(labels);
    await repo.createCircleInvite("repeat", invite);
    expect(await repo.redeemCircleInvite("repeat", invite, saved, connect(saved.contactSub!, "inviter"))).toBe(true);
    expect(await repo.listCircleConnections("inviter")).toEqual([{ ...saved, ...labels }]);
    const sample = createSampleManaliTrip();
    const tripId = sample.id;
    const owner = { tripId, userSub: "owner", role: "OWNER" as const };
    const trip = await repo.createTrip(sample, owner);
    expect(await repo.getMemberGrant(tripId, "owner")).toEqual(owner);
    const friend = {tripId, userSub:"jay", role:"MEMBER" as const};
    await repo.putMemberGrant(friend);
    expect(await repo.listMembers(tripId)).toContainEqual(friend);
    const question = {id:"q", text:"Stay?", author:"Jay", topic:"SafarSaathi", sentAt:new Date().toISOString()};
    const reply = {...question, id:"a", author:"SafarSaathi", topic:"Assistant", text:"Still to confirm."};
    await repo.postMessage(tripId,question,friend.userSub,reply);
    expect(await repo.recentMessages(tripId)).toEqual([question,reply]);
    const firstChatPage = await repo.messagePage(tripId, undefined, 1);
    expect(firstChatPage.messages).toHaveLength(1);
    expect(firstChatPage.nextCursor).toBeTruthy();
    const secondChatPage = await repo.messagePage(tripId, firstChatPage.nextCursor, 1);
    expect(secondChatPage.messages).toHaveLength(1);
    expect(secondChatPage.messages[0].id).not.toBe(firstChatPage.messages[0].id);
    await repo.removeMember(tripId,friend.userSub);
    expect(await repo.getMemberGrant(tripId,friend.userSub)).toBeNull();
    await expect(repo.postMessage(tripId,{...question,id:"blocked"},friend.userSub)).rejects.toThrow();
    expect(await repo.recentMessages(tripId)).toEqual([question,reply]);
    const { version } = projectFamilyVersion(trip, { recipientSub: "parent" });
    const publish = (number: number) => repo.putFamilyVersion(tripId, { ...version, number }, {
      tripId, parentSub: "parent", latestVersion: number, revoked: false,
      recipientLabel: "Mum", updatedAt: new Date().toISOString(),
    });
    await publish(1);
    await expect(publish(1)).rejects.toMatchObject({ statusCode: 409 });
    await publish(2);
    const replies = ["One", "Two", "Three"].map((text) => ({
      text, item: "Plan", date: "Today", action: "Ask",
    }));
    await Promise.all(replies.map((reply) => repo.appendFeedback(tripId, 1, reply)));
    expect((await repo.listFamilyVersions(tripId))[0].feedback).toEqual(expect.arrayContaining(replies));
    await repo.revokeFamilyVersion(tripId, 2, "parent");
    expect(await repo.getParentGrant(tripId, "parent")).toMatchObject({ latestVersion: 1, revoked: false });
    await expect(repo.appendFeedback(tripId, 2, replies[0])).rejects.toMatchObject({ statusCode: 409 });
    await repo.saveTripOptimistic(trip, 1);
    await expect(publish(3)).rejects.toMatchObject({ statusCode: 409 });
    expect(await repo.getFamilyVersion(tripId, 3)).toBeNull();
    await repo.revokeFamilyVersion(tripId, 1, "parent");
    expect(await repo.getParentGrant(tripId, "parent")).toMatchObject({ revoked: true });
    await repo.deleteTrip(tripId);
    expect(await repo.getParentGrant(tripId, "parent")).toBeNull();
    expect(await repo.getMemberGrant(tripId, "owner")).toBeNull();
    await repo.cleanupDeletedTrip(tripId);
    expect(await repo.getTrip(tripId)).toBeNull();
    expect(await repo.listMembers(tripId)).toEqual([]);
    expect(await repo.listFamilyVersions(tripId)).toEqual([]);
    await expect(repo.createTrip(sample, owner)).rejects.toThrow();
  } finally {
    await client.send(new DeleteTableCommand({ TableName }));
    client.destroy();
  }
}, 20000);
