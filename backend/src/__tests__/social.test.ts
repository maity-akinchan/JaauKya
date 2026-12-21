import { galleryAccess } from "../services/gallery.js";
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
    const store = repo.circleStore;
    for (const [userSub, digit] of [["alice","a"],["bob","b"]]) {
      const email = userSub+"@example.org";
      const profile = {...UserProfileSchema.parse({userSub,email,displayName:userSub,updatedAt:"today",
        phoneHash:digit.repeat(64),mobileVerified:true}),verifiedEmail:email};
      await repo.putProfile(profile);
    }
    await repo.putCircleConnection({ownerSub:"legacy",contactSub:"alice",connectionId:"conn-"+randomUUID(),
      email:"alice@example.org",displayName:"Alice",role:"traveler",relation:"friend",status:"active",createdAt:"today"});
    expect((await repo.listCircleConnections("legacy"))[0]).toMatchObject({status:"invited",contactSub:undefined});
    const list = (sub:string) => store.run(sub,{action:"list"},repo);
    await store.run("alice",{action:"claim",handle:"alice"},repo);
    await expect(store.run("bob",{action:"claim",handle:"alice"},repo)).rejects.toMatchObject({statusCode:409});
    expect(await store.run("bob",{action:"find",handle:"alice"},repo)).toEqual({matches:[{userSub:"alice",displayName:"alice"}]});
    const send = () => store.run("bob",{action:"send",target:"alice",lookup:"alice"},repo);
    await expect(store.run("bob",{action:"send",target:"alice",lookup:"b".repeat(64)},repo)).rejects.toMatchObject({statusCode:409});
    await send();
    await expect(send()).rejects.toMatchObject({statusCode:409});
    const first=(await list("bob")).requests![0];
    expect(first.incoming).toBe(false);
    await expect(store.run("bob",{action:"accept",peer:"alice",id:first.id},repo)).rejects.toMatchObject({statusCode:409});
    await store.run("bob",{action:"cancel",peer:"alice",id:first.id},repo);
    await send();
    await expect(store.run("alice",{action:"accept",peer:"bob",id:first.id},repo)).rejects.toMatchObject({statusCode:409});
    const request=(await list("alice")).requests![0];
    await store.run("alice",{action:"decline",peer:"bob",id:request.id},repo);
    await store.run("bob",{action:"send",target:"alice",lookup:"a".repeat(64)},repo);
    const last=(await list("alice")).requests![0];
    await store.run("alice",{action:"accept",peer:"bob",id:last.id},repo);
    expect((await list("bob")).requests).toHaveLength(0);
    expect(await repo.listCircleConnections("bob")).toHaveLength(1);
    expect(await repo.listCircleConnections("alice")).toHaveLength(1);
    const notice=(await list("bob")).alerts![0];
    await store.run("alice",{action:"dismiss",id:notice.id},repo);
    expect((await list("bob")).alerts).toHaveLength(1);
    await store.run("bob",{action:"dismiss",id:notice.id},repo);
    expect((await list("bob")).alerts).toHaveLength(0);
    await store.run("alice",{action:"claim",handle:"alice2"},repo);
    expect(await store.run("bob",{action:"find",handle:"alice"},repo)).toEqual({matches:[]});
    const {room:privateChat}=await call("alice",undefined,{kind:"direct",memberSubs:["bob"]});
    await call("alice",privateChat.id,{action:"typing",active:true});
    expect((await call("bob",privateChat.id)).typing).toEqual(["alice"]);
    const sent=await call("alice",privateChat.id,{action:"message",text:"hello"});
    expect((await call("bob",privateChat.id)).typing).toEqual([]);
    expect((await call("alice",privateChat.id)).seen).toEqual([]);
    await call("bob",privateChat.id,{action:"seen",messageId:sent.message.id});
    expect((await call("alice",privateChat.id)).seen).toEqual(["bob"]);
    await call("alice",privateChat.id,{action:"message",text:"another"});
    expect((await call("alice",privateChat.id)).seen).toEqual([]);
    await store.run("alice",{action:"block",peer:"bob"},repo);
    expect(await repo.listCircleConnections("bob")).toHaveLength(0);
    expect(await repo.listCircleConnections("alice")).toHaveLength(0);
    expect(await repo.canReadSocialRoom(privateChat.id,"bob")).toBe(false);
    const publicPost={authorSub:"alice",visibility:"public"} as Parameters<ReturnType<typeof galleryAccess>["canRead"]>[0];
    expect(await galleryAccess(repo,"bob").canRead(publicPost)).toBe(false);
    expect(await galleryAccess(repo,"one").canRead(publicPost)).toBe(true);
    expect((await call("bob")).rooms).toEqual([]);
    await expect(call("bob",privateChat.id,{action:"message",text:"blocked"})).rejects.toMatchObject({statusCode:403});
    await expect(store.run("bob",{action:"send",target:"alice",lookup:"alice2"},repo)).rejects.toMatchObject({statusCode:409});
    await store.run("alice",{action:"unblock",peer:"bob"},repo);
    expect((await list("alice")).blocked).toEqual([]);
    expect(await repo.listCircleConnections("alice")).toHaveLength(0);
    const direct = {kind:"direct",memberSubs:["one"]};
    const {room} = await call("owner",undefined,direct);
    expect((await call("owner",undefined,direct)).room.id).toBe(room.id);
    await call("one",room.id,{action:"message",text:"hello"});
    expect((await list("owner")).alerts).toContainEqual(expect.objectContaining({text:"New message in Chats"}));
    expect(JSON.stringify((await list("owner")).alerts)).not.toContain("hello");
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
    expect((await list(member)).alerts).toContainEqual(expect.objectContaining({ text:"Trip join request accepted" }));
    expect((await list("owner")).alerts).toContainEqual(expect.objectContaining({ text:"New trip join request" }));
    await call(member,invite.id,{action:"message",text:"Joined"});
    await repo.removeMember(trip.id,member);
    await expect(call(member,invite.id)).rejects.toMatchObject({statusCode:403});
  } finally {
    await client.send(new DeleteTableCommand({TableName}));
    client.destroy();
  }
}, 30000);
