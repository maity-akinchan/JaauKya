import { it, expect, vi } from "vitest";
import { notifyTrip } from "../services/notices.js";
import { InMemoryJaauKyaRepository } from "./in-memory-repo.js";

it("keeps trip chat private and sends check-ins only to active family grants", async () => {
  const notify = vi.fn().mockResolvedValue(undefined);
  const repo = Object.assign(new InMemoryJaauKyaRepository(), {
    circleStore: { notify },
    listMembers: vi.fn().mockResolvedValue([
      { userSub: "organiser", role: "OWNER" },
      { userSub: "traveller", role: "MEMBER" },
    ]),
    listFamilyVersions: vi
      .fn()
      .mockResolvedValue([
        { recipientSub: "parent" },
        { recipientSub: "parent" },
        { recipientSub: "former" },
        { recipientSub: "removed", revoked: true },
      ]),
    getParentGrant: vi
      .fn()
      .mockImplementation(async (_trip, sub) => ({
        revoked: sub === "former",
      })),
  });
  await notifyTrip(repo, "trip", "traveller", "chat");
  expect(notify.mock.calls.map((c) => c[0])).toEqual(["organiser"]);
  notify.mockClear();
  await notifyTrip(repo, "trip", "traveller", "update");
  expect(notify.mock.calls.map((c) => c[0])).toEqual(["organiser", "parent"]);
  notify.mockClear();
  await notifyTrip(repo, "trip", "parent", "feedback");
  expect(notify.mock.calls.map((c) => c[0])).toEqual(["organiser"]);
});
