import { createHash, randomUUID } from "node:crypto";
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  DeleteCommand,
  PutCommand,
  type DynamoDBDocumentClient,
} from "@aws-sdk/lib-dynamodb";
import type { CircleConnection, UserProfile } from "@jaaukya/shared";
import { z } from "zod";
import { HttpError } from "../lib/http.js";
import { isVerifiedContact } from "../lib/identity.js";
import type { ProfileRepositoryPort } from "../lib/dynamo.js";

const handle = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_]{3,23}$/);
export const circleAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({ action: z.literal("claim"), handle }),
  z.object({
    action: z.literal("send"),
    lookup: z.union([z.string().regex(/^[a-f0-9]{64}$/), handle]),
    target: z.string().min(1).max(128),
  }),
  z.object({ action: z.literal("find"), handle }),
  z.object({
    action: z.literal("dismiss"),
    id: z.union([z.string().uuid(), z.string().regex(/^[a-f0-9]{64}$/)]),
  }),
  z.object({
    action: z.enum(["accept", "decline", "cancel"]),
    peer: z.string().min(1).max(128),
    id: z.string().uuid(),
  }),
]);
const day = 86400;
const now = () => Math.floor(Date.now() / 1000);
const key = (sub: string, sk: string) => ({ PK: "USER#" + sub, SK: sk });
const conflict = () =>
  new HttpError(
    409,
    "CIRCLE_CONFLICT",
    "Request unavailable.",
    undefined,
    "Already connected, pending or expired. Refresh My Circle.",
  );
export function connection(
  from: UserProfile,
  to: UserProfile,
): CircleConnection {
  return {
    connectionId:
      "conn-" +
      createHash("sha256").update(to.userSub).digest("hex").slice(0, 32),
    ownerSub: from.userSub,
    contactSub: to.userSub,
    displayName: to.displayName,
    email: to.email,
    relation: to.role === "parent" ? "guardian" : "friend",
    role: to.role === "parent" ? "parent" : "traveler",
    status: "active",
    createdAt: new Date().toISOString(),
  };
}
export function alertItem(sub: string, text: string) {
  const id = randomUUID();
  return {
    ...key(sub, "NOTICE#" + id),
    id,
    text,
    createdAt: Date.now(),
    expiresAt: now() + 30 * day,
  };
}
export class CircleStore {
  constructor(
    private db: Pick<DynamoDBDocumentClient, "send">,
    private table: string,
  ) {}
  async notify(sub: string, text: string) {
    await this.db.send(
      new PutCommand({ TableName: this.table, Item: alertItem(sub, text) }),
    );
  }
  async run(
    sub: string,
    input: z.infer<typeof circleAction>,
    repo: ProfileRepositoryPort,
  ) {
    const TableName = this.table;
    const get = async (Key: ReturnType<typeof key>) =>
      (
        await this.db.send(
          new GetCommand({ TableName, Key, ConsistentRead: true }),
        )
      ).Item;
    const handleKey = key(sub, "HANDLE");
    const directory = (name: string) => ({ PK: "HANDLE#" + name, SK: "OWNER" });
    const rows = async (prefix: string) => {
      const result = await this.db.send(
        new QueryCommand({
          TableName,
          ConsistentRead: true,
          KeyConditionExpression: "PK = :pk AND begins_with(SK,:prefix)",
          ExpressionAttributeValues: {
            ":pk": "USER#" + sub,
            ":prefix": prefix,
          },
        }),
      );
      return (result.Items ?? []).filter((r) => r.expiresAt > now());
    };
    if (input.action === "list") {
      const [mine, pending, alerts] = await Promise.all([
        get(handleKey),
        rows("REQUEST#"),
        rows("NOTICE#"),
      ]);
      return {
        handle: mine?.handle,
        requests: pending.map(({ id, peer, name, incoming }) => ({
          id,
          peer,
          name,
          incoming,
        })),
        alerts: alerts
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 30)
          .map(({ id, text, createdAt }) => ({ id, text, createdAt })),
      };
    }
    if (input.action === "dismiss") {
      await this.db.send(
        new DeleteCommand({ TableName, Key: key(sub, "NOTICE#" + input.id) }),
      );
      return {};
    }
    const me = await repo.getProfile(sub);
    if (!isVerifiedContact(me, me?.email) || !me.mobileVerified)
      throw new HttpError(403, "VERIFY", "Verify your profile.");
    try {
      if (input.action === "claim") {
        await this.db.send(
          new TransactWriteCommand({
            TransactItems: [
              { ...handleKey, handle: input.handle },
              { ...directory(input.handle), sub },
            ].map((Item) => ({
              Put: {
                TableName,
                Item,
                ConditionExpression: "attribute_not_exists(PK)",
              },
            })),
          }),
        );
        return {};
      }
      if (input.action === "find") {
        const owner = await get(directory(input.handle));
        const profile =
          owner && owner.sub !== sub ? await repo.getProfile(owner.sub) : null;
        return {
          matches:
            isVerifiedContact(profile, profile?.email) && profile.mobileVerified
              ? [{ userSub: profile.userSub, displayName: profile.displayName }]
              : [],
        };
      }
      const peer = input.action === "send" ? input.target : input.peer;
      if (peer === sub) throw conflict();
      const mine = key(sub, "REQUEST#" + peer),
        theirs = key(peer, "REQUEST#" + sub);
      if (input.action === "send") {
        const other = await repo.getProfile(peer);
        if (
          !isVerifiedContact(other, other?.email) ||
          !other.mobileVerified ||
          (input.lookup.length === 64
            ? other.phoneHash !== input.lookup
            : (await get(directory(input.lookup)))?.sub !== peer)
        )
          throw conflict();
        if (
          (await repo.listCircleConnections(sub)).some(
            (c) => c.contactSub === peer && c.status === "active",
          )
        )
          throw conflict();
        const request = { id: randomUUID(), expiresAt: now() + 7 * day };
        await this.db.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                ...mine,
                ...request,
                peer,
                name: other.displayName,
                incoming: false,
              },
              {
                ...theirs,
                ...request,
                peer: sub,
                name: me.displayName,
                incoming: true,
              },
            ].map((Item) => ({
              Put: {
                TableName,
                Item,
                ConditionExpression:
                  "attribute_not_exists(PK) OR expiresAt <= :now",
                ExpressionAttributeValues: { ":now": now() },
              },
            })),
          }),
        );
        return {};
      }
      const deletes = [mine, theirs].map((Key, i) => ({
        Delete: {
          TableName,
          Key,
          ConditionExpression:
            "#id = :id AND incoming = :incoming AND expiresAt > :now",
          ExpressionAttributeNames: { "#id": "id" },
          ExpressionAttributeValues: {
            ":id": input.id,
            ":now": now(),
            ":incoming":
              i === 0 ? input.action !== "cancel" : input.action === "cancel",
          },
        },
      }));
      if (input.action !== "accept") {
        await this.db.send(
          new TransactWriteCommand({ TransactItems: deletes }),
        );
        return {};
      }
      const other = await repo.getProfile(peer);
      if (!isVerifiedContact(other, other?.email) || !other.mobileVerified)
        throw conflict();
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            ...deletes,
            ...[connection(me, other), connection(other, me)].map((c) => ({
              Update: {
                TableName,
                Key: key(c.ownerSub, "CIRCLE#" + c.connectionId),
                UpdateExpression:
                  "SET entityType = :type, #c = if_not_exists(#c,:contact)",
                ExpressionAttributeNames: { "#c": "connection" },
                ExpressionAttributeValues: { ":type": "CIRCLE", ":contact": c },
              },
            })),
            {
              Put: {
                TableName,
                Item: alertItem(
                  peer,
                  me.displayName + " accepted your request",
                ),
              },
            },
          ],
        }),
      );
      return {};
    } catch (e) {
      if ((e as Error).name === "TransactionCanceledException")
        throw conflict();
      throw e;
    }
  }
}
