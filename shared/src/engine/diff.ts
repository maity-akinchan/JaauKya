import { Trip, TripDiff } from "../schemas.js";
import { calculateCost } from "./cost.js";
import { activePlan, arrayEquals, formatMoney, goingMembers } from "./format.js";
import { evaluateTaskStatus } from "./tasks.js";

/** Deterministic "What Changed?" diff between two trip revisions or plan options. */
export function computeDiff(oldTrip: Trip, newTrip: Trip, today: Date = new Date()): TripDiff {
  const changed: string[] = [];
  const oldPlan = activePlan(oldTrip);
  const newPlan = activePlan(newTrip);

  const pushChange = (label: string, before: unknown, after: unknown) => {
    const b = String(before ?? "");
    const a = String(after ?? "");
    if (b !== a) {
      changed.push(`${label} · ${b.trim() || "Pending"} → ${a.trim() || "Pending"}`);
    }
  };

  pushChange("Dates", oldTrip.dates, newTrip.dates);
  pushChange("From", oldTrip.origin, newTrip.origin);
  pushChange("Destination", oldTrip.destination, newTrip.destination);
  pushChange(
    "Travelers",
    goingMembers(oldTrip).map((m) => m.name).join(", "),
    goingMembers(newTrip).map((m) => m.name).join(", ")
  );
  pushChange("Stay", oldPlan.stay, newPlan.stay);
  pushChange("Rooms", oldPlan.rooms, newPlan.rooms);
  pushChange("Nights", oldPlan.nights, newPlan.nights);
  pushChange("Return", oldPlan.bus, newPlan.bus);
  pushChange("Departure", oldPlan.departure, newPlan.departure);
  pushChange("Outing", oldPlan.outing, newPlan.outing);
  pushChange("Finish", oldPlan.end, newPlan.end);
  pushChange("Transfer (min)", oldPlan.transfer, newPlan.transfer);
  pushChange("Buffer (min)", oldPlan.buffer, newPlan.buffer);
  pushChange("Backup", oldPlan.backup, newPlan.backup);

  if (JSON.stringify(oldPlan.itinerary) !== JSON.stringify(newPlan.itinerary)) {
    changed.push("Daily itinerary updated");
  }
  pushChange("Target", formatMoney(oldTrip.budget), formatMoney(newTrip.budget));

  const beforeCost = calculateCost(oldTrip);
  const afterCost = calculateCost(newTrip);
  const prevShare = beforeCost.shares[0];
  const currShare = afterCost.shares[0];
  if (prevShare !== undefined && currShare !== undefined && prevShare !== currShare) {
    const delta = currShare - prevShare;
    const sign = delta > 0 ? "+" : "";
    changed.push(`Known share · ${formatMoney(currShare)} (${sign}${formatMoney(delta)})`);
  }
  if (!arrayEquals(beforeCost.missing, afterCost.missing)) {
    changed.push(`Missing prices · ${afterCost.missing.join(", ") || "None"}`);
  }
  if (JSON.stringify(oldPlan.prices) !== JSON.stringify(newPlan.prices) && prevShare === currShare) {
    changed.push("Cost breakdown updated");
  }

  const again: string[] = [];
  const still: string[] = [];
  for (const task of newTrip.tasks) {
    const prior = oldTrip.tasks.find((t) => t.id === task.id);
    const status = evaluateTaskStatus(newTrip, task, today);
    const latestAnswer = task.answers[task.answers.length - 1];
    const priorAnswer = prior?.answers[prior.answers.length - 1];

    if (status === "Check again") {
      again.push(task.question);
    } else if (!prior) {
      changed.push(`Added · ${task.question}`);
    } else if (
      JSON.stringify(latestAnswer) !== JSON.stringify(priorAnswer) ||
      status !== evaluateTaskStatus(oldTrip, prior, today)
    ) {
      changed.push(`${task.question} · ${latestAnswer?.text || status}`);
    } else if (task.owner !== prior.owner || task.due !== prior.due) {
      changed.push(`${task.question} · ${task.owner} ${task.due}`.trim());
    } else if (status === "Answered") {
      still.push(task.question);
    }
  }

  for (const oldTask of oldTrip.tasks) {
    if (!newTrip.tasks.some((t) => t.id === oldTask.id)) {
      changed.push(`Removed · ${oldTask.question}`);
    }
  }

  return { changed, again, still };
}
