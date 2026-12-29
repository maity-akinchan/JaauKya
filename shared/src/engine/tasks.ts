import { Answer, Task, Trip } from "../schemas.js";
import { computeFacts } from "./cost.js";
import { activePlan, arrayEquals, formatNow } from "./format.js";

export function computeTaskScope(trip: Trip, task: Task): string[] {
  const plan = activePlan(trip);
  const linked =
    task.item === "Occupancy"
      ? plan.prices.filter((pr) => pr.item === "Stay" && pr.party > 0)
      : task.item === "Return"
        ? plan.prices.filter((pr) => pr.item === "Return")
        : [];
  const amounts = linked.flatMap((pr) => [
    pr.label,
    String(pr.amount),
    pr.unit,
    pr.date,
  ]);
  return [task.question, task.item, ...computeFacts(trip, task.item), ...amounts];
}

export function isExpiredDate(value: string, today: Date = new Date()): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!isoMatch) return true;
  const target = new Date(
    Number(isoMatch[1]),
    Number(isoMatch[2]) - 1,
    Number(isoMatch[3])
  );
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Number.isNaN(target.getTime()) || target < startOfToday;
}

export function evaluateTaskStatus(trip: Trip, task: Task, today: Date = new Date()): string {
  if (task.frozenStatus) return task.frozenStatus;
  const latest = task.answers[task.answers.length - 1];
  if (!latest) return "Open";
  if (!arrayEquals(computeTaskScope(trip, task), latest.scope) || isExpiredDate(latest.expiry, today)) {
    return "Check again";
  }
  return latest.result;
}

export function openTasks(trip: Trip, today: Date = new Date()): Task[] {
  return trip.tasks.filter((task) => evaluateTaskStatus(trip, task, today) !== "Answered");
}

export function answerTask(
  trip: Trip,
  taskId: string,
  input: {
    text: string;
    source?: string;
    date?: string;
    result?: string;
    expiry?: string;
    owner?: string;
  }
): Trip {
  const target = trip.tasks.find((t) => t.id === taskId);
  if (!target) return trip;
  const record: Answer = {
    text: input.text,
    source: input.source ?? "",
    date: input.date ?? formatNow(),
    result: input.result ?? "Answered",
    expiry: input.expiry ?? "",
    owner: input.owner ?? target.owner,
    scope: computeTaskScope(trip, target),
  };
  return {
    ...trip,
    tasks: trip.tasks.map((t) =>
      t.id === taskId ? { ...t, answers: [...t.answers, record] } : t
    ),
  };
}
