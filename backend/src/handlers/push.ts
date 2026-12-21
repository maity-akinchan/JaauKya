import { createHash } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  DeleteCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  CreatePlatformEndpointCommand,
  PublishCommand,
  SNSClient,
  SetEndpointAttributesCommand,
} from "@aws-sdk/client-sns";
import type { DynamoDBStreamEvent } from "aws-lambda";
import { z } from "zod";
import { HttpError } from "../lib/http.js";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sns = new SNSClient({});
const TableName = process.env.TABLE_NAME;
const device = (sub: string) => ({ PK: "USER#" + sub, SK: "PUSH" });
export const pushRequest = z.object({
  token: z.string().trim().min(32).max(4096).nullable(),
});

export async function registerPush(sub: string, token: string | null) {
  const Key = device(sub);
  if (!token) {
    await db.send(new DeleteCommand({ TableName, Key }));
    return;
  }
  const PlatformApplicationArn = process.env.PUSH_APPLICATION_ARN;
  if (!PlatformApplicationArn)
    throw new HttpError(503, "PUSH_DISABLED", "Push unavailable.");
  const { EndpointArn } = await sns.send(
    new CreatePlatformEndpointCommand({ PlatformApplicationArn, Token: token }),
  );
  if (!EndpointArn)
    throw new HttpError(503, "PUSH_DISABLED", "Registration failed.");
  await sns.send(
    new SetEndpointAttributesCommand({
      EndpointArn,
      Attributes: { Enabled: "true", Token: token },
    }),
  );
  await db.send(
    new PutCommand({
      TableName,
      Item: {
        ...Key,
        endpoint: EndpointArn,
        expiresAt: Math.floor(Date.now() / 1000) + 30 * 86400,
      },
    }),
  );
}

// Data-only delivery allows the app to reject a stale device binding after logout.
export function payload(sub: string, event: string) {
  const data = {
    account: createHash("sha256").update(sub).digest("hex"),
    event,
  };
  return JSON.stringify({
    default: "Jaau Kya?",
    GCM: JSON.stringify({
      fcmV1Message: { message: { data, android: { ttl: "300s" } } },
    }),
  });
}
export async function handler(event: DynamoDBStreamEvent) {
  for (const record of event.Records) {
    const image = record.dynamodb?.NewImage;
    const pk = image?.PK?.S,
      sk = image?.SK?.S;
    if (
      !pk?.startsWith("USER#") ||
      !(
        sk?.startsWith("NOTICE#") ||
        (sk?.startsWith("REQUEST#") && image?.incoming?.BOOL)
      )
    )
      continue;
    const sub = pk.slice(5);
    const { Item } = await db.send(
      new GetCommand({ TableName, Key: device(sub), ConsistentRead: true }),
    );
    if (!Item?.endpoint || Item.expiresAt <= Date.now() / 1000) continue;
    try {
      await sns.send(
        new PublishCommand({
          TargetArn: Item.endpoint,
          MessageStructure: "json",
          Message: payload(sub, record.eventID ?? sk),
        }),
      );
    } catch (e) {
      if (
        !["EndpointDisabledException", "NotFoundException"].includes(
          (e as Error).name,
        )
      )
        throw e;
    }
  }
}
