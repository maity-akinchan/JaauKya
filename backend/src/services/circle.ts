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
  z.object({ action: z.literal("block"), peer: z.string().min(1).max(128) }),
  z.object({ action: z.literal("unblock"), peer: z.string().min(1).max(128) }),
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
export function noBlockChecks(TableName: string, a: string, b: string) {
  return [key(a, "BLOCK#" + b), key(b, "BLOCK#" + a)].map((Key) => ({
    ConditionCheck: {
      TableName,
      Key,
      ConditionExpression: "attribute_not_exists(PK)",
    },
  }));
}
export class CircleStore {
  constructor(
    private db: Pick<DynamoDBDocumentClient, "send">,
    private table: string,
  ) {}
  async blocked(a: string, b: string) {
    const rows = await Promise.all(
      [key(a, "BLOCK#" + b), key(b, "BLOCK#" + a)].map((Key) =>
        this.db.send(
          new GetCommand({ TableName: this.table, Key, ConsistentRead: true }),
        ),
      ),
    );
    return rows.some((row) => !!row.Item);
  }

  async disconnect(
    repo: ProfileRepositoryPort,
    sub: string,
    peer: string,
    block = false,
  ) {
    const TableName = this.table;
    const [mine, theirs] = await Promise.all([
      repo.listCircleConnections(sub),
      repo.listCircleConnections(peer),
    ]);
    const contacts = [
      ...mine.filter((c) => c.contactSub === peer),
      ...theirs.filter((c) => c.contactSub === sub),
    ];
    const keys = [
      key(sub, "REQUEST#" + peer),
      key(peer, "REQUEST#" + sub),
      ...contacts.map((c) => key(c.ownerSub, "CIRCLE#" + c.connectionId)),
    ];
    const profile = block ? await repo.getProfile(peer) : null;
    await this.db.send(
      new TransactWriteCommand({
        TransactItems: [
          ...keys.map((Key) => ({ Delete: { TableName, Key } })),
          ...(block
            ? [
                {
                  Put: {
                    TableName,
                    Item: {
                      ...key(sub, "BLOCK#" + peer),
                      peer,
                      name: profile?.displayName ?? "Blocked account",
                    },
                  },
                },
              ]
            : []),
        ],
      }),
    );
  }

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
      return (result.Items ?? []).filter(
        (r) => !r.expiresAt || r.expiresAt > now(),
      );
    };
    if (input.action === "list") {
      const [mine, pending, alerts, blocked] = await Promise.all([
        get(handleKey),
        rows("REQUEST#"),
        rows("NOTICE#"),
        rows("BLOCK#"),
      ]);
      return {
        handle: mine?.handle,
        blocked: blocked.map(({ peer, name }) => ({ peer, name })),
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
      if (input.action === "block" || input.action === "unblock") {
        if (input.peer === sub) throw conflict();
        if (input.action === "block")
          await this.disconnect(repo, sub, input.peer, true);
        else
          await this.db.send(
            new DeleteCommand({
              TableName,
              Key: key(sub, "BLOCK#" + input.peer),
            }),
          );
        return {};
      }
      if (input.action === "claim") {
        const previous = await get(handleKey);
        if (previous?.handle === input.handle) return {};
        if (previous) {
          await this.db.send(
            new TransactWriteCommand({
              TransactItems: [
                {
                  Delete: {
                    TableName,
                    Key: directory(previous.handle),
                    ConditionExpression: "#s = :s",
                    ExpressionAttributeNames: { "#s": "sub" },
                    ExpressionAttributeValues: { ":s": sub },
                  },
                },
                {
                  Put: {
                    TableName,
                    Item: { ...directory(input.handle), sub },
                    ConditionExpression: "attribute_not_exists(PK)",
                  },
                },
                {
                  Put: {
                    TableName,
                    Item: { ...handleKey, handle: input.handle },
                  },
                },
              ],
            }),
          );
          return {};
        }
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
          owner && owner.sub !== sub && !(await this.blocked(sub, owner.sub))
            ? await repo.getProfile(owner.sub)
            : null;
        return {
          matches:
            isVerifiedContact(profile, profile?.email) && profile.mobileVerified
              ? [{ userSub: profile.userSub, displayName: profile.displayName }]
              : [],
        };
      }
      const peer = input.action === "send" ? input.target : input.peer;
      if (peer === sub || (await this.blocked(sub, peer))) throw conflict();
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
              ...noBlockChecks(TableName, sub, peer),
              ...[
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
            ],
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
            ...noBlockChecks(TableName, sub, peer),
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
