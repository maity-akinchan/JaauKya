import type {
  ProfileRepositoryPort,
  TripRepositoryPort,
} from "../lib/dynamo.js";
import { logStructured } from "../lib/http.js";

type Inbox = {
  circleStore?: Pick<
    NonNullable<ProfileRepositoryPort["circleStore"]>,
    "notify"
  >;
};

// A failed secondary delivery must not turn a saved post into a retry.
export async function notifyAccount(
  repo: Inbox,
  recipient: string,
  text: string,
) {
  try {
    await repo.circleStore?.notify(recipient, text);
  } catch {
    logStructured("WARN", "notice_failed", {});
  }
}

export async function notifyTrip(
  repo: TripRepositoryPort & Inbox,
  tripId: string,
  actor: string,
  kind: "chat" | "update" | "feedback",
) {
  if (!repo.circleStore) return;
  try {
    const members = (await repo.listMembers?.(tripId)) ?? [];
    const targets = new Set(
      members
        .filter((m) => kind !== "feedback" || m.role === "OWNER")
        .map((m) => m.userSub),
    );
    if (kind === "update") {
      const versions = await repo.listFamilyVersions(tripId);
      const ids = new Set(
        versions.flatMap((v) =>
          !v.revoked && v.recipientSub ? [v.recipientSub] : [],
        ),
      );
      await Promise.all(
        [...ids].map(async (id) => {
          const grant = await repo.getParentGrant(tripId, id);
          if (grant && !grant.revoked) targets.add(id);
        }),
      );
    }
    targets.delete(actor);
    const text = {
      chat: "New message in a trip chat",
      update: "A trip check-in is available",
      feedback: "New feedback on a family review",
    }[kind];
    await Promise.all([...targets].map((id) => notifyAccount(repo, id, text)));
  } catch {
    logStructured("WARN", "trip_notice_failed", {});
  }
}
