import { describe, expect, it } from "vitest";
import { matchTripsFromUtterance, type MatchableTrip } from "./trip-match.js";

const TRIPS: MatchableTrip[] = [
  { id: "t1", title: "Manali Snow Break", destination: "Manali", origin: "Delhi" },
  { id: "t2", title: "Goa Beach Weekend", destination: "Goa", origin: "Mumbai" },
  { id: "t3", title: "Manali College Trek", destination: "Manali", origin: "Chandigarh" },
];

describe("matchTripsFromUtterance", () => {
  it("detects explicit trip listing queries in English, Hinglish, and #trip", () => {
    expect(matchTripsFromUtterance("What trips do I have?", TRIPS).intent).toBe("list_trips");
    expect(matchTripsFromUtterance("Mere kaunse trips hain?", TRIPS).intent).toBe("list_trips");
    expect(matchTripsFromUtterance("#trip", TRIPS).intent).toBe("list_trips");
  });

  it("auto-selects a trip without extra question when user asks to open/switch", () => {
    const res = matchTripsFromUtterance("Switch to my Goa trip", TRIPS);
    expect(res).toEqual({ intent: "select_trip", trip: TRIPS[1], question: "" });
  });

  it("auto-selects a trip and preserves the actual question for one-turn answering", () => {
    const res = matchTripsFromUtterance("Does Manali Snow Break hotel have room heating?", TRIPS);
    expect(res.intent).toBe("select_trip");
    if (res.intent === "select_trip") {
      expect(res.trip.id).toBe("t1");
      expect(res.question).toContain("heating");
    }
  });

  it("flags ambiguity when two trips match the same destination equally", () => {
    const res = matchTripsFromUtterance("Tell me about Manali", TRIPS);
    expect(res.intent).toBe("ambiguous");
    if (res.intent === "ambiguous") {
      expect(res.matches.map((t) => t.id)).toEqual(["t1", "t3"]);
    }
  });

  it("returns none when no trip is mentioned", () => {
    const res = matchTripsFromUtterance("Hotel mein heater hai kya?", TRIPS);
    expect(res).toEqual({ intent: "none", question: "Hotel mein heater hai kya?" });
  });
});
