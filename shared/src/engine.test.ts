import { describe, expect, it } from "vitest";
import {
  activePlan,
  answerTask,
  calculateCost,
  chooseOption,
  computeDiff,
  createSampleManaliTrip,
  evaluateTaskStatus,
  evaluateTimingShortfall,
  matchConcernLocally,
  openTasks,
  PRICE_UNITS,
  PriceSchema,
  projectFamilyVersion,
  respondToVersion,
  revokeVersion,
  withPlan,
} from "./index.js";

describe("Jaau Kya? Shared Dependency Engine (parity with Kotlin Model.kt)", () => {
  const original = createSampleManaliTrip();
  const heat = original.tasks[0];
  const fare = original.tasks.find((t) => t.question.includes("fare"))!;

  it("treats omitted Android quote amounts as unknown", () => {
    expect(PriceSchema.parse({ label: "Stay" }).amount).toBeNull();
    expect(PriceSchema.parse({ label: "Stay", amount: 0 }).amount).toBe(0);
  });

  it("swapping stays invalidates stay answers while preserving fare and history", () => {
    const cheaper = chooseOption(original, 1);
    expect(calculateCost(original).shares[0]).toBe(760000);
    expect(calculateCost(cheaper).shares[0]).toBe(720000);
    expect(evaluateTaskStatus(cheaper, heat)).toBe("Check again");
    expect(evaluateTaskStatus(cheaper, fare)).toBe("Answered");

    const diff = computeDiff(original, cheaper);
    expect(diff.again).toContain(heat.question);
    expect(diff.still).toContain(fare.question);

    const changed = answerTask(cheaper, heat.id, {
      text: "No heaters",
      source: "Reception",
      result: "Doesn't fit",
    });
    const current = changed.tasks[0];
    expect(current.answers).toHaveLength(2);
    expect(evaluateTaskStatus(changed, current)).toBe("Doesn't fit");
    expect(openTasks(changed).some((t) => t.id === current.id)).toBe(true);
    expect(evaluateTaskStatus({ ...original, title: "New title" }, heat)).toBe("Answered");
  });

  it("changing party size invalidates only occupancy-dependent costs and tasks", () => {
    const three = { ...original, members: original.members.slice(0, -1) };
    const cost = calculateCost(three);
    expect(cost.shares).toEqual([520000, 520000, 520000]);
    expect(cost.missing).toContain("Rooms");
    expect(evaluateTaskStatus(three, heat)).toBe("Answered");
    expect(evaluateTaskStatus(three, fare)).toBe("Answered");
    const occ = three.tasks.find((t) => t.item === "Occupancy")!;
    expect(evaluateTaskStatus(three, occ)).toBe("Check again");
  });

  it("prevents stale fare carry-over on both draft switch and direct departure edit", () => {
    const edited = withPlan(original, { ...activePlan(original), departure: "15:30" });
    for (const trip of [chooseOption(original, 2), edited]) {
      const cost = calculateCost(trip);
      expect(cost.missing).toContain("Return bus");
      expect(cost.shares[0]).toBe(610000);
      expect(evaluateTaskStatus(trip, fare)).toBe("Check again");
      expect(evaluateTaskStatus(trip, heat)).toBe("Answered");
    }
    expect(calculateCost({ ...original, dates: "New dates" }).missing).toContain("Rooms");
  });

  it("aggregates per-stop quotes into the trip total", () => {
    const trip = createSampleManaliTrip();
    const base = calculateCost(trip).total;
    const plan = { ...trip.options[trip.selected], itinerary: [{ day: 1, time: "10:00", title: "Fort", cost: 50000 }, { day: 1, time: "12:00", title: "Lunch" }] };
    const next = { ...trip, options: trip.options.map((o, i) => (i === trip.selected ? plan : o)) };
    expect(calculateCost(next).total).toBe(base + 50000);
  });

  it("balances group prices and integer-paise remainders cleanly", () => {
    const prices = PRICE_UNITS.map((unit) => ({
      label: unit,
      amount: 1,
      unit,
      date: "",
      link: "",
      item: "Other",
      party: 0,
      scope: [],
    }));
    const priced = withPlan(original, { ...activePlan(original), prices, rooms: 2, nights: 3 });
    expect(calculateCost(priced).total).toBe(4 + 6 + 2 + 3 + 1);

    const split = withPlan(priced, {
      ...activePlan(priced),
      prices: [{ label: "Cab", amount: 101, unit: "Group", date: "", link: "", item: "Other", party: 0, scope: [] }],
    });
    const splitCost = calculateCost(split);
    expect(splitCost.shares).toEqual([26, 25, 25, 25]);
    expect(splitCost.shares.reduce((a, b) => a + b, 0)).toBe(splitCost.total);
  });

  it("computes deterministic timing shortfalls", () => {
    const plan = activePlan(original);
    const eval1 = evaluateTimingShortfall(plan);
    expect(eval1.shortBy).toBe(15);
    expect(eval1.latestEnd).toBe("15:45");
    expect(evaluateTimingShortfall({ ...plan, end: eval1.latestEnd }).shortBy).toBe(0);
    expect(evaluateTimingShortfall({ ...plan, end: "25:00" }).shortBy).toBeNull();
  });

  it("enforces strict family privacy projection and revocation", () => {
    const enriched = withPlan(
      {
        ...original,
        tasks: [
          ...original.tasks,
          { id: "priv-1", question: "private task", item: "Stay", owner: "", due: "", required: false, visible: false, answers: [] },
        ],
        checkIns: ["private message"],
      },
      {
        ...activePlan(original),
        prices: activePlan(original).prices.map((p) => ({ ...p, link: "https://private.example/quote" })),
      }
    );

    const { trip: withV1 } = projectFamilyVersion(enriched, { recipient: "Mum", names: true, costs: true });
    const withFeedback = respondToVersion(withV1, 1, {
      item: "Stay",
      text: "private question",
      date: "18 Dec",
      action: "Ask",
    });
    const { trip: withV2 } = projectFamilyVersion(withFeedback, { recipient: "Dad", names: false, costs: true });
    const v2Snapshot = withV2.versions[1].trip;

    expect(JSON.stringify(v2Snapshot)).not.toContain("private");
    expect(JSON.stringify(v2Snapshot)).not.toContain("Riya");
    expect(v2Snapshot.options).toHaveLength(1);
    expect(calculateCost(v2Snapshot)).toEqual(calculateCost(original));

    const revoked = revokeVersion(withV2, 1);
    const afterRevokedAttempt = respondToVersion(revoked, 1, {
      item: "Stay",
      text: "late reply",
      date: "19 Dec",
      action: "Ask",
    });
    expect(afterRevokedAttempt.versions[0].feedback).toHaveLength(1);
  });

  it("grounds multilingual parent questions without fabricating unconfirmed facts", () => {
    const recorded = matchConcernLocally(original, "Hotel mein heater hai kya?", "hinglish");
    expect(recorded.groundingStatus).toBe("RECORDED");
    expect(recorded.citations).toHaveLength(1);
    expect(recorded.citations[0].owner).toBe("Riya");

    const unconfirmed = matchConcernLocally(original, "Does the hotel have a medical kit?", "en-IN");
    expect(unconfirmed.groundingStatus).toBe("UNCONFIRMED");
    expect(unconfirmed.suggestedChecklistTask).not.toBeNull();

    const timingReq = matchConcernLocally(original, "সন্ধ্যা পাঁচটার মধ্যে হোটেলে ফিরে এসো", "bn-IN");
    expect(timingReq.groundingStatus).toBe("TIMING_CONFLICT");
    expect(timingReq.suggestedChangePreview?.requestedValue).toBe("সন্ধ্যা পাঁচটার মধ্যে হোটেলে ফিরে এসো");
    expect(matchConcernLocally(original, "Please return by 4:30 pm").suggestedChangePreview?.requestedValue)
      .toBe("Please return by 4:30 pm");
    const plan = original.options[original.selected];
    plan.itinerary[0].cost = 12500;
    const hidden = projectFamilyVersion(original, { costs: false }).version.trip;
    expect(hidden.options[0].itinerary[0].cost).toBeUndefined();
    expect(plan.itinerary[0].cost).toBe(12500);
    expect(matchConcernLocally(hidden, "Is heating available?")).toMatchObject({
      groundingStatus: "UNCONFIRMED", citations: [],
    });
  });

  it("answers overarching Bento review prompts (stay, budget, Plan B, group, return, itinerary) deterministically", () => {
    const trip = createSampleManaliTrip();
    const stayAns = matchConcernLocally(trip, "Tell me about the stay at Pinecrest Homestay and any backup stay.", "en-IN");
    expect(stayAns.groundingStatus).toBe("RECORDED");
    expect(stayAns.answerSummary).toContain(trip.options[trip.selected].stay);

    const budgetAns = matchConcernLocally(trip, "Break down the per-person budget and any missing quotes.", "hinglish");
    expect(budgetAns.answerSummary).toMatch(/₹/);

    const groupAns = matchConcernLocally(trip, "Who is going on this trip?", "en-IN");
    expect(groupAns.groundingStatus).toBe("RECORDED");
    expect(groupAns.answerSummary).toContain("Aanya");

    const backupAns = matchConcernLocally(trip, "What is the backup plan if the schedule or weather changes?", "en-IN");
    expect(backupAns.groundingStatus).toBe("RECORDED");
    expect(backupAns.answerSummary).not.toMatch(/\bsafe\b/i);

    const itinAns = matchConcernLocally(trip, "What are the travel dates and itinerary?", "en-IN");
    expect(itinAns.groundingStatus).toBe("RECORDED");
  });
});
