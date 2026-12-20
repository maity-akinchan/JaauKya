import type { Trip } from "./schemas.js";

export function planEditField(label: string) {
  switch (label.trim().toLowerCase().replace(/[_-]/g, " ")) {
    case "trip name": return "title";
    case "destination": return "destination";
    case "origin": return "origin";
    case "date":
    case "dates": return "dates";
    case "stay":
    case "hotel": return "stay";
    case "return departure":
    case "return time":
    case "departure": return "departure";
    case "return transport":
    case "return service": return "bus";
    case "backup plan":
    case "backup": return "backup";
    case "backup route": return "backupRoute";
    default: return null;
  }
}

export function draftPlanEdit(trip: Trip, label: string, rawValue: string) {
  const field = planEditField(label);
  const value = rawValue.trim();
  if (!field || !value || value.length > 120 || /[\r\n]/.test(value)) return null;
  if (field === "departure" && !/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  if (field === "title" || field === "destination" || field === "origin" || field === "dates") {
    return { before: trip[field], value, trip: { ...trip, [field]: value } };
  }
  const current = trip.options[trip.selected];
  if (!current) return null;
  return {
    before: current[field] ?? "",
    value,
    trip: { ...trip, options: trip.options.map((plan, i) => i === trip.selected ? { ...plan, [field]: value } : plan) },
  };
}
