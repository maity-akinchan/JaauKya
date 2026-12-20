import { describe, expect, it } from "vitest";
import { estimateRouteLeg, findNextCheckpoint, googleMapsUrlFor, haversineKm } from "./geo-helpers.js";

describe("geo-helpers", () => {
  const delhi = { lat: 28.6139, lng: 77.209 };
  const manali = { lat: 32.2432, lng: 77.1892 };

  it("computes realistic road-adjusted distance and ETA", () => {
    const straight = haversineKm(delhi, manali);
    expect(straight).toBeGreaterThan(390);
    expect(straight).toBeLessThan(420);
    const leg = estimateRouteLeg(delhi, manali, "bus");
    expect(leg.distanceKm).toBeGreaterThan(straight);
    expect(leg.estimatedMinutes).toBeGreaterThan(600);
    expect(leg.etaLabel).toMatch(/^~\d+h/);
  });

  it("detects arrival within radius and picks closest checkpoint", () => {
    const nearManali = { lat: 32.2435, lng: 77.1895 };
    const info = findNextCheckpoint(nearManali, [
      { id: "o", label: "Delhi", kind: "origin", point: delhi },
      { id: "d", label: "Manali", kind: "destination", point: manali },
    ]);
    expect(info?.waypoint.id).toBe("d");
    expect(info?.arrived).toBe(true);
  });

  it("builds safe HTTPS Google Maps URL", () => {
    const url = googleMapsUrlFor(manali, "Manali Mall");
    expect(url).toMatch(/^https:\/\/maps\.google\.com\/\?q=/);
  });
});
