import { Plan, Trip } from "../schemas.js";

/** Format integer paise as Indian Rupees (e.g. 760000 -> "₹7,600"). */
export function formatMoney(paise: number): string {
  const rupees = paise / 100;
  const hasPaise = paise % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function formatNow(date: Date = new Date()): string {
  const day = date.getDate();
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hh}:${mm}`;
}

export function activePlan(trip: Trip): Plan {
  return trip.options[trip.selected] ?? trip.options[0];
}

export function goingMembers(trip: Trip) {
  return trip.members.filter((m) => m.going);
}

export function arrayEquals(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function parseClockMinutes(value: string): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export interface TimingEvaluation {
  shortBy: number | null;
  latestEnd: string;
}

/** Deterministic return-timing check using entered transfer + extra buffer minutes. */
export function evaluateTimingShortfall(plan: Plan): TimingEvaluation {
  const dep = parseClockMinutes(plan.departure);
  if (dep === null) return { shortBy: null, latestEnd: "" };
  const cutoff = dep - plan.transfer - plan.buffer;
  const mod = ((cutoff % 1440) + 1440) % 1440;
  const hh = String(Math.floor(mod / 60)).padStart(2, "0");
  const mm = String(mod % 60).padStart(2, "0");
  const latestEnd = `${hh}:${mm}${cutoff < 0 ? " the previous day" : ""}`;
  const finish = parseClockMinutes(plan.end);
  if (finish === null) return { shortBy: null, latestEnd };
  return { shortBy: Math.max(0, finish - cutoff), latestEnd };
}
