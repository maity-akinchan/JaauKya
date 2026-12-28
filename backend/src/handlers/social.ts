import { alertItem, noBlockChecks } from "../services/circle.js";
import { AwsMediaStorageService, hydrateAvatarUrl, type MediaStoragePort } from "../services/media.js";
import { createHash, randomUUID } from "node:crypto";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, UpdateCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { applyReactionToggle, CHAT_REACTION_KEYS, extractChatTags } from "@jaaukya/shared";
import { z } from "zod";
import type { AuthContext } from "../lib/auth.js";
import type { MediaRepositoryPort, ProfileRepositoryPort, TripRepositoryPort } from "../lib/dynamo.js";
import { isVerifiedContact } from "../lib/identity.js";
import { HttpError, jsonResponse, parseJsonBody } from "../lib/http.js";
import { enforceUserQuota } from "../lib/quota.js";

const create = z.object({
  kind: z.enum(["direct", "group", "invite"]),
  title: z.string().trim().max(80).default(""),
  memberSubs: z.array(z.string().min(1).max(128)).min(1).max(20),
  tripId: z.string().min(1).optional(),
  slots: z.number().int().min(1).max(20).optional(),
});
const action = z.discriminatedUnion("action", [
  z.object({action:z.literal("typing"),active:z.boolean()}),
  z.object({action:z.literal("seen"),messageId:z.string().uuid()}),
  z.object({
    action: z.literal("message"),
    text: z.string().trim().max(1000).optional(),
    tags: z.array(z.string().trim().min(1).max(24)).max(8).optional(),
    mediaId: z.string().min(1).max(120).optional(),
    mediaType: z.enum(["image", "video", "audio"]).optional(),
    viewOnce: z.boolean().optional(),
  }).superRefine((message, ctx) => {
    if (!message.text && !message.mediaId) {
      ctx.addIssue({ code: "custom", path: ["text"], message: "A message needs text or an attachment." });
    }
    if (message.mediaId && !message.mediaType) {
      ctx.addIssue({ code: "custom", path: ["mediaType"], message: "Attachment type is required." });
    }
  }),
  z.object({
    action: z.literal("react"),
    messageId: z.string().min(1).max(120),
    reaction: z.enum(CHAT_REACTION_KEYS),
  }),
  z.object({
    action: z.literal("view"),
    messageId: z.string().min(1).max(120),
  }),
  z.object({ action: z.literal("request") }),
  z.object({ action: z.literal("accept"), sub: z.string().min(1) }),
  z.object({ action: z.literal("decline"), sub: z.string().min(1) }),
]);
type Person = { sub: string; name: string; status: "owner" | "joined" | "pending" | "invited" | "declined" };
type Room = { id: string; title: string; kind: "direct" | "group" | "invite"; people: Person[];
  tripId?: string; slots: number; revision: number };
type Repo = TripRepositoryPort &
  Partial<Pick<ProfileRepositoryPort, "circleStore" | "getProfile" | "listCircleConnections">> &
  Partial<Pick<MediaRepositoryPort, "getMediaRecord">>;
const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const denied = () => new HttpError(403, "ACCESS_DENIED", "This conversation isn't available.");
const conflict = () => new HttpError(409, "ROOM_CHANGED", "Refresh the conversation and try again.");

export async function social(event: APIGatewayProxyEventV2, auth: AuthContext, repo: Repo,
  db = client, TableName = process.env.TABLE_NAME ?? "JaauKyaTable",
  answerMention?: (question: string) => Promise<string>,
  mediaStorage: MediaStoragePort = new AwsMediaStorageService()) {
  if (!auth.isTraveler) throw denied();
  const sub = auth.sub;
  const id = event.pathParameters?.roomId;
  const read = event.requestContext.http.method === "GET";
  const key = (value: string) => ({ PK: "ROOM#" + value, SK: "META" });
  const load = async (value: string) => {
    const res = await db.send(new GetCommand({ TableName, Key: key(value), ConsistentRead: true }));
    const room = res.Item?.room as Room | undefined;
    const me = room?.people.find(p => p.sub === sub);
    if (!room || !me || me.status === "declined") return;
    const peer=room.people.find(p=>p.sub!==sub);
    if(room.kind==="direct" && peer && await repo.circleStore?.blocked(sub,peer.sub)) return;
    if (room.tripId && !await repo.getMemberGrant(room.tripId,
      me.status === "joined" ? sub : room.people[0].sub)) return;
    return { room, me, state:res.Item!, unreadId: res.Item?.unread?.[sub] as string | undefined };
  };
  const view = (room: Room, me: Person) => ({
    id: room.id, kind: room.kind, slots: room.slots, status: me.status,
    title: room.kind === "direct" ? room.people.find(p => p.sub !== sub)?.name : room.title,
    peer:room.kind==="direct"?room.people.find(p=>p.sub!==sub)?.sub:undefined,
    ownerSub: room.people[0].sub, ownerName: room.people[0].name,
    tripId: me.status === "owner" || me.status === "joined" ? room.tripId : undefined,
    requests: me.status === "owner" ? room.people.filter(p => p.status === "pending")
      .map(({ sub, name }) => ({ sub, name })) : [],
  });
  if (!id && read) {
    const rooms = [];
    let cursor: Record<string, unknown> | undefined;
    do {
      const page = await db.send(new QueryCommand({ TableName, ConsistentRead: true,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: { ":pk": "USER#" + sub, ":prefix": "INBOX#" },
        ScanIndexForward: false, Limit: 25, ExclusiveStartKey: cursor }));
      const entries = await Promise.all((page.Items ?? []).map(i => load(i.roomId)));
      for (const entry of entries) {
        if (!entry) continue;
        const base = view(entry.room, entry.me);
        let avatarUrl: string | undefined;
        if (base.peer && repo.getProfile) {
          const peerProfile = await repo.getProfile(base.peer).catch(() => null);
          avatarUrl = await hydrateAvatarUrl(peerProfile, repo, mediaStorage);
        }
        rooms.push({ ...base, ...(avatarUrl ? { avatarUrl } : {}), unread: !!entry.unreadId });
      }
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return jsonResponse(200, { rooms });
  }
  if (!read) await enforceUserQuota(repo, sub, "social");
  const circle = () => repo.listCircleConnections?.(sub);
  async function friend(target: string, contacts: Awaited<ReturnType<typeof circle>>) {
    if(await repo.circleStore?.blocked(sub,target)) throw denied();
    const linked = contacts?.find(c =>
      c.contactSub === target && c.relation === "friend" && c.status === "active");
    const profile = linked && await repo.getProfile?.(target);
    if (!linked || !isVerifiedContact(profile, linked.email) || profile.role !== "traveler") throw denied();
    return profile.displayName;
  }
  if (!id) {
    const body = parseJsonBody(event, create);
    const targets = [...new Set(body.memberSubs)];
    const invite = body.kind === "invite";
    if (targets.includes(sub) || (body.kind === "direct" ? targets.length !== 1 : !body.title)
      || (invite && (!body.tripId || !body.slots))) {
      throw new HttpError(400, "INVALID_ROOM", "Check the title, recipients and available places.");
    }
    if (invite && (await repo.getMemberGrant(body.tripId!, sub))?.role !== "OWNER") throw denied();
    const people: Person[] = [{ sub, name: auth.name, status: "owner" }];
    const contacts = await circle();
    const names = await Promise.all(targets.map(target => friend(target, contacts)));
    targets.forEach((target, i) => people.push({ sub: target, name: names[i], status: invite ? "invited" : "joined" }));
    const roomId = body.kind === "direct"
      ? createHash("sha256").update(JSON.stringify([sub, ...targets].sort())).digest("hex")
      : randomUUID();
    const room: Room = { id: roomId, people, kind: body.kind, title: body.title,
      slots: invite ? body.slots! : 0, tripId: invite ? body.tripId : undefined, revision: 1 };
    const stamp = new Date().toISOString();
    const items = [{ ...key(room.id), room }, ...people.slice(1).map(p=>alertItem(p.sub, invite ? "New trip invitation" : "New chat in Messages")), ...people.map(p => ({
      PK: "USER#" + p.sub, SK: "INBOX#" + stamp + "#" + room.id, roomId: room.id,
    }))];
    try {
      await db.send(new TransactWriteCommand({ TransactItems: [
        ...targets.flatMap(target=>noBlockChecks(TableName,sub,target)),
        ...items.map(Item => ({ Put: { TableName, Item, ConditionExpression: "attribute_not_exists(PK)" } }))
      ] }));
    } catch (error) {
      if (body.kind !== "direct" || (error as Error).name !== "TransactionCanceledException") throw error;
      const existing = await load(roomId);
      if (!existing) throw conflict();
      return jsonResponse(200, { room: view(existing.room, existing.me) });
    }
    return jsonResponse(201, { room: view(room, people[0]) });
  }
  const current = await load(id);
  if (!current) throw denied();
  const { room, me } = current;
  const joined = me.status === "joined" || me.status === "owner";
  if (read) {
    if (!joined) throw denied();
    const page = await db.send(new QueryCommand({ TableName, ConsistentRead: true,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": key(id).PK, ":prefix": "MSG#" }, Limit: 100, ScanIndexForward: false }));
    const messages = (page.Items ?? []).map(item => item.message).reverse();
    if (current.unreadId && messages.some(m => m.id === current.unreadId)) {
      // A newer delivery must survive a racing history fetch.
      await db.send(new UpdateCommand({
        TableName, Key: key(id), UpdateExpression: "REMOVE #u.#me",
        ConditionExpression: "#u.#me = :seen",
        ExpressionAttributeNames: { "#u": "unread", "#me": sub },
        ExpressionAttributeValues: { ":seen": current.unreadId },
      })).catch(() => { /* Retry on the next history refresh. */ });
    }
    const others=room.people.filter(p=>p.sub!==sub && ["owner","joined"].includes(p.status));
    const typing=others.filter(p=>current.state["typing#"+p.sub]>Date.now()).map(p=>p.name);
    const seen=others.filter(p=>current.state["seen#"+p.sub]===messages.at(-1)?.id && messages.length).map(p=>p.name);
    return jsonResponse(200, { messages, typing, seen });
  }
  const input = parseJsonBody(event, action);
  if(input.action==="typing" || input.action==="seen"){
    if(!joined) throw denied();
    const typing=input.action==="typing";
    if(!typing && current.state.latestId!==input.messageId) return jsonResponse(200,{ok:false});
    await db.send(new UpdateCommand({TableName,Key:key(id),
      UpdateExpression:"SET #signal = :value", ConditionExpression:typing?"attribute_exists(PK)":"latestId = :value",
      ExpressionAttributeNames:{"#signal":input.action+"#"+sub},
      ExpressionAttributeValues:{":value":typing?(input.active?Date.now()+6500:0):input.messageId}
    }));
    return jsonResponse(200,{ok:true});
  }
  if (input.action === "message") {
    if (!joined) throw denied();
    if (input.mediaId) {
      const attachment = await repo.getMediaRecord?.(input.mediaId);
      const mediaTypeMatches = attachment?.contentType.startsWith(`${input.mediaType}/`);
      if (!attachment || attachment.scope !== "social" || attachment.targetId !== id ||
        attachment.ownerSub !== sub || !mediaTypeMatches) throw denied();
    }
    const extractedTags = [...new Set([...(input.tags ?? []), ...extractChatTags(input.text ?? "")])].slice(0, 8);
    const message = {
      id: randomUUID(),
      text: input.text ?? "",
      tags: extractedTags.length ? extractedTags : undefined,
      mediaId: input.mediaId,
      mediaType: input.mediaType,
      viewOnce: input.viewOnce,
      viewedBy: input.viewOnce ? [] : undefined,
      authorSub: sub,
      authorName: auth.name,
      createdAt: new Date().toISOString(),
    };
    async function deliver(item: { id: string; createdAt: string; authorSub: string }) {
      const recipients = room.people.filter(p => p.sub !== item.authorSub && ["joined", "owner"].includes(p.status));
      const unread = Object.fromEntries(recipients.map(p => [p.sub, item.id]));
      await db.send(new TransactWriteCommand({ TransactItems: [
        ...(room.kind==="direct"?noBlockChecks(TableName,room.people[0].sub,room.people[1].sub):[]),
        ...recipients.map(p=>({Put:{TableName,Item:{...alertItem(p.sub,"New message in Chats"),SK:"NOTICE#"+room.id,id:room.id}}})),
        { Put: { TableName, Item: { PK: key(room.id).PK, SK: "MSG#" + item.createdAt + "#" + item.id, message: item } } },
        { Update: { TableName, Key: key(room.id), UpdateExpression: "SET #u = :unread, latestId = :latest REMOVE #typing",
          ConditionExpression: "#room.#rev = :rev",
          ExpressionAttributeNames: { "#typing":"typing#"+item.authorSub, "#u": "unread", "#room": "room", "#rev": "revision" },
          ExpressionAttributeValues: { ":latest":item.id, ":unread": unread, ":rev": room.revision } } },
      ] }));
    }
    await deliver(message);
    if (room.kind === "group" && /@safar\s*saathi\b/i.test(message.text)) {
      const question = message.text.replace(/@safar\s*saathi\b/gi, "").trim();
      let text = "Ask me a travel planning question. To work on a saved trip, DM me and type #trip.";
      if (question && answerMention) {
        try {
          await enforceUserQuota(repo, sub, "trip_assistant");
          text = await answerMention(question);
        } catch {
          text = "I couldn’t answer right now. Try mentioning me again in a moment.";
        }
      }
      const reply = { id: randomUUID(), text: text.slice(0, 1600), authorSub: "assistant:safarsaathi",
        authorName: "Safar Saathi", createdAt: new Date(Math.max(Date.now(), Date.parse(message.createdAt) + 1)).toISOString() };
      await deliver(reply).catch(() => {});
      return jsonResponse(201, { ok: true, message });
    }
    return jsonResponse(201, { ok: true, message });
  }
  if (input.action === "react") {
    if (!joined) throw denied();
    const page = await db.send(new QueryCommand({ TableName, ConsistentRead: true,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": key(id).PK, ":prefix": "MSG#" }, Limit: 100, ScanIndexForward: false }));
    const row = (page.Items ?? []).find((item) => item.message?.id === input.messageId);
    if (!row) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found.");
    const updated = {
      ...row.message,
      reactions: applyReactionToggle(row.message.reactions, input.reaction, sub),
    };
    await db.send(new PutCommand({ TableName, Item: { ...row, message: updated } }));
    return jsonResponse(200, { ok: true, message: updated });
  }
  if (input.action === "view") {
    if (!joined) throw denied();
    const page = await db.send(new QueryCommand({ TableName, ConsistentRead: true,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": key(id).PK, ":prefix": "MSG#" }, Limit: 100, ScanIndexForward: false }));
    const row = (page.Items ?? []).find((item) => item.message?.id === input.messageId);
    if (!row) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found.");
    const viewedBy = [...new Set([...(row.message.viewedBy ?? []), sub])];
    const updated = { ...row.message, viewedBy };
    await db.send(new PutCommand({ TableName, Item: { ...row, message: updated } }));
    return jsonResponse(200, { ok: true, message: updated });
  }
  if (!room.tripId) throw denied();
  const previous = room.revision++;
  const writes: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]> = [];
  if (input.action === "request") {
    if (me.status !== "invited" || !room.slots || await repo.getMemberGrant(room.tripId, sub)) throw conflict();
    me.status = "pending";
    writes.push({ Put: { TableName, Item: alertItem(room.people[0].sub, "New trip join request") } });
  } else {
    const target = room.people.find(p => p.sub === input.sub && p.status === "pending");
    if (me.status !== "owner" || !target) throw denied();
    target.status = input.action === "accept" ? "joined" : "declined";
    writes.push({ Put: { TableName, Item: alertItem(target.sub,
      input.action === "accept" ? "Trip join request accepted" : "Trip join request declined") } });
    if (input.action === "accept") {
      if (!room.slots) throw conflict();
      const name = await friend(target.sub, await circle());
      room.slots--;
      const tripId = room.tripId;
      const PK = "TRIP#" + tripId;
      writes.push(
        { ConditionCheck: { TableName, Key: { PK, SK: "META" }, ConditionExpression: "attribute_exists(revision)" } },
        { ConditionCheck: { TableName, Key: { PK, SK: "MEMBER#" + sub }, ConditionExpression: "#g.#r = :owner",
          ExpressionAttributeNames: { "#g": "grant", "#r": "role" }, ExpressionAttributeValues: { ":owner": "OWNER" } } },
        { Put: { TableName, ConditionExpression: "attribute_not_exists(PK)", Item: {
          PK, SK: "MEMBER#" + target.sub, GSI1PK: "USER#" + target.sub, GSI1SK: PK,
          entityType: "MEMBER", tripId, grant: { tripId, userSub: target.sub, name, role: "MEMBER" },
        } } },
      );
    }
  }
  writes.push({ Update: { TableName, Key: key(id), UpdateExpression: "SET #room = :room",
    ConditionExpression: "#room.#rev = :old", ExpressionAttributeNames: { "#room": "room", "#rev": "revision" },
    ExpressionAttributeValues: { ":old": previous, ":room": room } } });
  try { await db.send(new TransactWriteCommand({ TransactItems: writes })); }
  catch (error) {
    if ((error as Error).name === "TransactionCanceledException") throw conflict();
    throw error;
  }
  return jsonResponse(200, { ok: true });
}
