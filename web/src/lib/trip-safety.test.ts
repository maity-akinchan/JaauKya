import { describe, expect, it } from "vitest";
import { distanceBetween, formatDistance, formatDuration, validPoint } from "./trip-safety";

describe("trip location helpers", () => {
  it("validates latitude and longitude bounds without accepting NaN", () => {
    expect(validPoint({ latitude: 30, longitude: 76 })).toBe(true);
    expect(validPoint({ latitude: 91, longitude: 76 })).toBe(false);
    expect(validPoint({ latitude: 30, longitude: 181 })).toBe(false);
    expect(validPoint({ latitude: Number.NaN, longitude: 76 })).toBe(false);
  });
  it("computes an approximate straight-line distance without claiming a road ETA", () => {
    expect(distanceBetween({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0 })).toBe(0);
    expect(distanceBetween({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo(111194.9, 0);
    expect(formatDistance(450)).toBe("450 m");
    expect(formatDistance(1500)).toBe("1.5 km");
    expect(formatDuration(5400)).toBe("1 h 30 min");
  });
});
