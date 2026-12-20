import { describe, expect, it, vi } from "vitest";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { createSampleManaliTrip } from "@jaaukya/shared";
import { DynamoTripRepository } from "../lib/dynamo.js";
import { createTripsHandler } from "../handlers/trips.js";

function event(query: Record<string,string>, signedIn = true): APIGatewayProxyEventV2 {
  return {
    rawPath: "/v1/planner-counts",
    queryStringParameters: query,
    requestContext: {
      http: { method: "GET" },
      authorizer: signedIn ? { jwt: { claims: { sub: "guardian", "cognito:groups": ["parent"] } } } : {},
    },
  } as unknown as APIGatewayProxyEventV2;
}

describe("Private planner totals", () => {
  it("requires sign-in and accepts only a known region without extra filters", async () => {
    const send = vi.fn().mockResolvedValue({ Item: { plannerTotal: 2056, email: "private" } });
    const repo = new DynamoTripRepository("test", undefined, { send });
    vi.spyOn(repo, "getProfile").mockResolvedValue(null);
    const handler = createTripsHandler(repo);
    const run = async (e: APIGatewayProxyEventV2) => await handler(e) as APIGatewayProxyStructuredResultV2;
    expect((await run(event({ regionCode: "IN-HP" }, false))).statusCode).toBe(401);
    expect((await run(event({ regionCode: "IN-HP", dates: "this-week" }))).statusCode).toBe(400);
    expect((await run(event({ regionCode: "private stay" }))).statusCode).toBe(400);
    expect(send).not.toHaveBeenCalled();
    const result = await run(event({ regionCode: " in-hp " }));
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body!)).toEqual({ regionCode: "IN-HP", plannersAtLeast: 2000 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("does not publish exact totals, small cohorts or missing records", async () => {
    const send = vi.fn();
    const repo = new DynamoTripRepository("test", undefined, { send });
    for (const [n, expected] of [[undefined, null], [0, null], [99, null], [100, 100], [201, 200]]) {
      send.mockResolvedValueOnce({ Item: { plannerTotal: n } });
      expect(await repo.regionPlannerFloor("IN-HP")).toBe(expected);
    }
  });

  it("deduplicates creators transactionally without account information in count rows", async () => {
    const send = vi.fn().mockResolvedValue({});
    const repo = new DynamoTripRepository("test", undefined, { send });
    const plan = { ...createSampleManaliTrip(), regionCode: "IN-HP" };
    const owner = { tripId: plan.id, userSub: "private-owner", role: "OWNER" as const };
    await repo.createTrip(plan, owner);
    const writes = send.mock.calls[0][0].input.TransactItems;
    expect(writes).toHaveLength(4);
    expect(writes[2].Put.ConditionExpression).toBe("attribute_not_exists(PK)");
    expect(writes[3].Update.Key).toEqual({ PK: "PLANNERS", SK: "IN-HP" });
    expect(JSON.stringify(writes.slice(2))).not.toContain(owner.userSub);
    send.mockRejectedValueOnce({ name: "TransactionCanceledException",
      CancellationReasons: [{}, {}, { Code: "ConditionalCheckFailed" }, {}] });
    await repo.createTrip({ ...plan, id: "another", regionCode: "in-hp" }, { ...owner, tripId: "another" });
    expect(send.mock.calls[1][0].input.TransactItems[2]).toEqual(writes[2]);
    expect(send.mock.calls[2][0].input.TransactItems).toHaveLength(2);
    await repo.createTrip({ ...plan, regionCode: "private location" }, owner);
    expect(send.mock.calls[3][0].input.TransactItems).toHaveLength(2);
    await repo.createTrip({ ...plan, regionCode: "IN-PB" }, owner);
    expect(send.mock.calls[4][0].input.TransactItems[2]).not.toEqual(writes[2]);
    const failed = { name: "TransactionCanceledException", CancellationReasons: [{ Code: "ConditionalCheckFailed" }] };
    send.mockRejectedValueOnce(failed);
    await expect(repo.createTrip(plan, owner)).rejects.toBe(failed);
    expect(send).toHaveBeenCalledTimes(6);
  });
});
