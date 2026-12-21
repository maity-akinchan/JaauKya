import { expect, it } from "vitest";
import { payload, pushRequest } from "../handlers/push.js";

it("sends only a device account check and deduplication ID", () => {
  const envelope = JSON.parse(payload("private-account", "event-1"));
  const { message } = JSON.parse(envelope.GCM).fcmV1Message;
  expect(message.data).toEqual({
    account: expect.stringMatching(/^[0-9a-f]{64}$/),
    event: "event-1",
  });
  expect(message.notification).toBeUndefined();
  expect(JSON.stringify(envelope)).not.toContain("private-account");
  expect(pushRequest.safeParse({ token: "" }).success).toBe(false);
  expect(pushRequest.parse({ token: null })).toEqual({ token: null });
});
