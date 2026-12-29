import { Feedback, Plan, Price, Task, Trip, Version } from "../schemas.js";
import { calculateAmount } from "./cost.js";
import { activePlan, formatNow, goingMembers } from "./format.js";
import { evaluateTaskStatus } from "./tasks.js";

/**
 * Privacy-boundary projection: only 1 active option, consented friend names,
 * visible checklist summaries, and no private links or internal notes cross to parents.
 */
export function withoutPlanCosts(plan: Plan): Plan {
  return {
    ...plan,
    prices: [],
    itinerary: plan.itinerary.map(({ cost, ...stop }) => stop),
    places: plan.places?.map((place) => ({ ...place, quotedAmountPaise: null })),
  };
}

export function projectFamilyVersion(
  trip: Trip,
  opts: {
    recipient?: string;
    recipientEmail?: string;
    recipientSub?: string;
    note?: string;
    promise?: string;
    names?: boolean;
    costs?: boolean;
    date?: string;
  } = {}
): { trip: Trip; version: Version } {
  const recipient = opts.recipient?.trim() || "Mum";
  const note = opts.note ?? trip.reason;
  const promise = opts.promise ?? "";
  const names = opts.names ?? true;
  const costs = opts.costs ?? true;
  const date = opts.date ?? formatNow();

  const people = goingMembers(trip);
  const group = people.map((person, i) => ({
    name: names && person.consent ? person.name : `Traveler ${i + 1}`,
    going: true,
    consent: person.consent,
  }));

  const alias = (name: string): string => {
    if (!name.trim()) return "";
    const idx = people.findIndex((p) => p.name === name);
    return idx >= 0 ? group[idx].name : "Group member";
  };

  const summaries: Task[] = trip.tasks
    .filter((task) => task.visible && (costs || task.item !== "Budget"))
    .map((task) => {
      const state = evaluateTaskStatus(trip, task);
      const latest = task.answers[task.answers.length - 1];
      const safeAnswer =
        latest && state !== "Check again" && costs
          ? [
              {
                ...latest,
                owner: alias(latest.owner),
                scope: [],
                source: "",
              },
            ]
          : [];
      return {
        ...task,
        owner: alias(task.owner),
        frozenStatus: state,
        answers: safeAnswer,
      };
    });

  const currentPlan = activePlan(trip);
  const safePrices: Price[] = costs
    ? currentPlan.prices.map((pr) => ({
        ...pr,
        link: "",
        scope: [],
        amount: calculateAmount(trip, pr) === null ? null : pr.amount,
      }))
    : [];

  const snapshot: Trip = {
    ...trip,
    members: group,
    tasks: summaries,
    options: [costs ? { ...currentPlan, prices: safePrices } : withoutPlanCosts(currentPlan)],
    budget: costs ? trip.budget : 0,
    selected: 0,
    versions: [],
    reason: note,
    checkIns: [],
  };

  const number = trip.versions.reduce((max, v) => Math.max(max, v.number), 0) + 1;
  const version: Version = {
    number,
    recipient,
    recipientEmail: opts.recipientEmail,
    recipientSub: opts.recipientSub,
    note,
    promise,
    date,
    trip: snapshot,
    feedback: [],
    revoked: false,
    costs,
  };

  return {
    trip: { ...trip, versions: [...trip.versions, version] },
    version,
  };
}

export function respondToVersion(trip: Trip, versionNumber: number, feedback: Feedback): Trip {
  return {
    ...trip,
    versions: trip.versions.map((v) =>
      v.number === versionNumber && !v.revoked
        ? { ...v, feedback: [...v.feedback, feedback] }
        : v
    ),
  };
}

export function revokeVersion(trip: Trip, versionNumber: number): Trip {
  return {
    ...trip,
    versions: trip.versions.map((v) =>
      v.number === versionNumber ? { ...v, revoked: true } : v
    ),
  };
}
