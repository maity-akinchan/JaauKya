import { expect, it } from "vitest";
import type { Trip } from "@jaaukya/shared";
import { checkInText, formatFix } from "../components/EmergencyCard";

const trip = {
  origin: "Delhi", destination: "Agra", dates: "10 May", selected: 0,
  options: [{ stay: "Hotel", bus: "Express", departure: "17:00" }],
  checkIns: ["Private history"],
} as Trip;

it("keeps itinerary details out of routine messages and history out of all messages", () => {
  expect(checkInText(trip, false, " Gate 2 ", "")).toBe("Trip check-in\nMy note: Gate 2");
  const message = checkInText(trip, true, "Gate 2", "");
  expect(message).toContain("Planned trip: Delhi → Agra");
  expect(message).toContain("Planned return: Express · 17:00");
  expect(message).toContain("112");
  expect(message).not.toContain("Private history");
});

it("displays time and accuracy only for recent valid positions", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");
  const pos = { coords: { latitude: 27.1751, longitude: 78.0421, accuracy: 13.4 }, timestamp: now } as GeolocationPosition;
  expect(formatFix(pos, now)).toBe("Location at 2026-01-01T00:00:00.000Z (±14 m)\nhttps://maps.google.com/?q=27.17510,78.04210");
  expect(formatFix(pos, now + 61_000)).toBe("");
  expect(formatFix(pos, now - 1)).toBe("");
  expect(formatFix({ ...pos, coords: { ...pos.coords, accuracy: NaN } }, now)).toBe("");
});
