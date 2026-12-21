import { social } from "../handlers/social.js";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { randomUUID } from "node:crypto";
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { UserProfileSchema, createSampleManaliTrip } from "@jaaukya/shared";
import { expect, it } from "vitest";
import { DynamoTripRepository } from "../lib/dynamo.js";

// Only use a disposable table on loopback. No cloud credentials are needed.
const port = Number(process.env.DYNAMODB_LOCAL_PORT);
it.skipIf(!port)("isolates room messages and prevents oversubscribed invitations", async () => {
  const client = new DynamoDBClient({
    endpoint: `http://127.0.0.1:${port}`,
    region: "ap-south-1",
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
  const TableName = "social-test-" + randomUUID();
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
    const db = DynamoDBDocumentClient.from(client,{marshallOptions:{removeUndefinedValues:true}});
    const trip = createSampleManaliTrip();
    await repo.createTrip(trip, {tripId:trip.id,userSub:"owner",role:"OWNER"});
    for (const userSub of ["one","two"]) {
      const email = userSub+"@example.org";
      const profile = {...UserProfileSchema.parse({userSub,email,displayName:userSub,updatedAt:"today"}),verifiedEmail:email};
      await repo.putProfile(profile);
      await repo.putCircleConnection({ownerSub:"owner",contactSub:userSub,connectionId:userSub,email,
        displayName:userSub,role:"traveler",relation:"friend",status:"active",createdAt:"today"});
    }
    async function call(sub:string,roomId?:string,body?:object) {
      const event = {pathParameters:{roomId},requestContext:{http:{method:body?"POST":"GET"}},body:JSON.stringify(body)} as APIGatewayProxyEventV2;
      const result = await social(event,{sub,name:sub,email:"",groups:[],isAdmin:false,isTraveler:true,isParent:false,accountStatus:"active"},repo,db,TableName);
      return JSON.parse(result.body!);
    }
    const direct = {kind:"direct",memberSubs:["one"]};
    const {room} = await call("owner",undefined,direct);
    expect((await call("owner",undefined,direct)).room.id).toBe(room.id);
    await call("one",room.id,{action:"message",text:"hello"});
    expect((await call("owner")).rooms[0].unread).toBe(true);
    expect((await call("one")).rooms[0].unread).toBe(false);
    expect((await call("owner",room.id)).messages[0].authorSub).toBe("one");
    expect((await call("owner")).rooms[0].unread).toBe(false);
    await expect(call("two",room.id)).rejects.toMatchObject({statusCode:403});
    const {room:invite} = await call("owner",undefined,{kind:"invite",title:"Hills",memberSubs:["one","two"],slots:1,tripId:trip.id});
    const inbox = await call("one");
    expect(JSON.stringify(inbox)).not.toContain(trip.id);
    await expect(call("one",invite.id)).rejects.toMatchObject({statusCode:403});
    for (const sub of ["one","two"]) await call(sub,invite.id,{action:"request"});
    await expect(call("one",invite.id,{action:"accept",sub:"two"})).rejects.toMatchObject({statusCode:403});
    const outcomes = await Promise.allSettled(["one","two"].map(sub=>call("owner",invite.id,{action:"accept",sub})));
    expect(outcomes.filter(o=>o.status==="fulfilled")).toHaveLength(1);
    const grants = await Promise.all(["one","two"].map(sub=>repo.getMemberGrant(trip.id,sub)));
    expect(grants.filter(Boolean)).toHaveLength(1);
    const member = grants.find(Boolean)!.userSub;
    await call(member,invite.id,{action:"message",text:"Joined"});
    await repo.removeMember(trip.id,member);
    await expect(call(member,invite.id)).rejects.toMatchObject({statusCode:403});
  } finally {
    await client.send(new DeleteTableCommand({TableName}));
    client.destroy();
  }
}, 30000);
