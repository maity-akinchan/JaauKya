import { CostBreakdown, Plan, Price, Trip } from "../schemas.js";
import { activePlan, arrayEquals, goingMembers } from "./format.js";

/**
 * Dependency fingerprint of the trip inputs that govern a given checklist or price domain.
 * Switching plans and switching back restores matching history cleanly.
 */
export function computeFacts(trip: Trip, item: string, p: Plan = activePlan(trip)): string[] {
  const people = goingMembers(trip);
  const location = [trip.destination, trip.dates];
  const room = [...location, p.stay];
  const ride = [...location, trip.origin, p.bus, p.departure];
  const occupancy = [...room, String(p.rooms), String(p.nights), String(people.length)];

  switch (item) {
    case "Stay":
      return room;
    case "Return":
      return ride;
    case "Pickup":
      return [...room, ...ride, String(p.transfer), String(p.buffer)];
    case "Personal":
      return [];
    case "Occupancy":
      return occupancy;
    case "Group":
      return people.map((m) => m.name).sort();
    case "Outing":
      return [...location, p.outing, p.end, p.backup];
    case "Budget":
      return [
        ...occupancy,
        ...ride,
        String(trip.budget),
        p.outing,
        ...p.prices.map((pr) =>
          JSON.stringify({
            label: pr.label,
            amount: pr.amount,
            unit: pr.unit,
            date: pr.date,
            item: pr.item,
            party: pr.party,
          })
        ),
      ];
    case "Other":
      return [...location, trip.origin];
    default:
      return [
        ...occupancy,
        ...ride,
        ...computeFacts(trip, "Outing", p),
        ...computeFacts(trip, "Group", p),
        String(p.transfer),
        String(p.buffer),
        ...p.itinerary.map((s) => `${s.day}|${s.time}|${s.title}`),
      ];
  }
}

export function computePriceScope(trip: Trip, price: Price, p: Plan = activePlan(trip)): string[] {
  const base = computeFacts(trip, price.item, p);
  return price.item === "Stay"
    ? [...base, String(p.rooms), String(p.nights)]
    : base;
}

export function chooseOption(trip: Trip, index: number): Trip {
  if (index < 0 || index >= trip.options.length) return trip;
  return { ...trip, selected: index };
}

export function withPlan(trip: Trip, nextPlan: Plan): Trip {
  const current = activePlan(trip);
  const priced = nextPlan.prices.map((price) => {
    const old = current.prices.find(
      (candidate) =>
        candidate.label === price.label &&
        candidate.amount === price.amount &&
        candidate.unit === price.unit &&
        candidate.date === price.date &&
        candidate.link === price.link &&
        candidate.item === price.item &&
        candidate.party === price.party &&
        arrayEquals(candidate.scope, price.scope)
    );
    const scope =
      old === undefined
        ? computePriceScope(trip, price, nextPlan)
        : old.scope.length > 0
          ? old.scope
          : computePriceScope(trip, old, current);
    return { ...price, scope };
  });

  const updatedPlan: Plan = { ...nextPlan, prices: priced };
  return {
    ...trip,
    options: trip.options.map((opt, idx) => (idx === trip.selected ? updatedPlan : opt)),
  };
}

export function calculateAmount(trip: Trip, price: Price): number | null {
  const people = goingMembers(trip);
  const n = people.length;
  const plan = activePlan(trip);
  if (n === 0 || (price.party !== 0 && price.party !== n)) return null;
  if (price.scope.length > 0 && !arrayEquals(price.scope, computePriceScope(trip, price, plan))) {
    return null;
  }
  if (price.amount === null || price.amount < 0) return null;

  let count: number;
  switch (price.unit) {
    case "Per person":
      count = n;
      break;
    case "Per room/night":
      count = plan.rooms * plan.nights;
      break;
    case "Per room":
      count = plan.rooms;
      break;
    case "Per night":
      count = plan.nights;
      break;
    case "Group":
      count = 1;
      break;
    default:
      return null;
  }
  if (count <= 0) return null;
  const result = price.amount * count;
  if (!Number.isSafeInteger(result)) return null;
  return result;
}

/** Exact integer-paise cost breakdown; remainder paise distribute deterministically. */
export function calculateCost(trip: Trip): CostBreakdown {
  const people = goingMembers(trip);
  const n = people.length;
  const plan = activePlan(trip);
  const missing: string[] = [];

  if (n === 0) missing.push("Travelers");
  const stopsTotal = plan.itinerary.reduce((sum, s) => sum + (s.cost ?? 0), 0);
  if (plan.prices.length === 0 && stopsTotal === 0) missing.push("Trip costs");

  // Per-stop quotes are whole-group amounts and aggregate into the total.
  let total = Number.isSafeInteger(stopsTotal) ? stopsTotal : 0;
  for (const price of plan.prices) {
    const value = calculateAmount(trip, price);
    if (value === null || !Number.isSafeInteger(total + value)) {
      missing.push(price.label);
    } else {
      total += value;
    }
  }

  const base = n > 0 ? Math.floor(total / n) : 0;
  const rem = n > 0 ? total % n : 0;
  const shares = Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));

  return { total, shares, missing };
}
