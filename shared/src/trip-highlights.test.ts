import { describe, expect, it } from "vitest";
import { TripSchema } from "./schemas.js";
import { buildTripReviewBrief } from "./trip-highlights.js";

function sampleTrip() {
  return TripSchema.parse({
    id: "trip-manali-1",
    title: "Manali Snow Trip",
    origin: "Delhi",
    destination: "Manali",
    dates: "12–15 Dec",
    reason: "Post-exam break with college friends",
    budget: 800000, // ₹8,000
    selected: 0,
    members: [
      { name: "Aarav", going: true, consent: true },
      { name: "Meera", going: true, consent: true },
      { name: "Rohan", going: true, consent: true },
    ],
    options: [
      {
        name: "Volvo + Homestay",
        stay: "Apple Orchard Homestay",
        backupStay: "Old Manali Guest House",
        rooms: 2,
        nights: 3,
        bus: "HRTC Volvo",
        departure: "18:00",
        backupRoute: "Chandigarh Shatabdi",
        transfer: 45,
        buffer: 45,
        outing: "Solang Valley",
        end: "16:00",
        backup: "Mall Road cafes & Tibetan Monastery",
        itinerary: [
          { day: 1, time: "10:00", title: "Check in", category: "stay" },
          { day: 2, time: "09:00", title: "Solang Valley", category: "sightseeing" },
        ],
        prices: [
          { label: "Homestay", amount: 250000, unit: "Per room/night", item: "Stay" },
          { label: "Volvo tickets", amount: 180000, unit: "Per person", item: "Return" },
        ],
      },
    ],
    tasks: [
      {
        id: "t1",
        item: "Stay",
        question: "Does the homestay have 24x7 hot water?",
        answers: [{ text: "Yes, solar + geyser confirmed.", owner: "Aarav", date: "1 Dec" }],
        frozenStatus: "Answered",
      },
      {
        id: "t2",
        item: "Return",
        question: "Is the return bus boarding point near the homestay?",
        answers: [],
        frozenStatus: "Open",
      },
    ],
  });
}

describe("buildTripReviewBrief", () => {
  it("produces rich highlight cards, readiness score, and tailored quick prompts", () => {
    const trip = sampleTrip();
    const brief = buildTripReviewBrief(trip, { includeCosts: true });

    expect(brief.readinessScore).toBeGreaterThanOrEqual(80);
    expect(brief.readinessLabel).toBe("Ready to review");
    expect(brief.travelerCount).toBe(3);
    expect(brief.answeredCount).toBe(1);
    expect(brief.totalChecks).toBe(2);
    expect(brief.headline).toContain("3-night Manali");
    expect(brief.highlights.map((h) => h.category)).toEqual([
      "stay",
      "return",
      "backup",
      "budget",
      "checks",
    ]);
    expect(brief.highlights[0].badge).toBe("Plan B set");
    expect(brief.highlights[1].tone).toBe("good");
    expect(brief.attentionItems.some((a) => a.id === "open-checks")).toBe(true);
    expect(brief.quickPrompts.length).toBeGreaterThanOrEqual(3);
  });

  it("respects includeCosts=false by omitting budget card and replacing with group card", () => {
    const trip = sampleTrip();
    const brief = buildTripReviewBrief(trip, { includeCosts: false });

    expect(brief.highlights.some((h) => h.category === "budget")).toBe(false);
    expect(brief.highlights.some((h) => h.category === "group")).toBe(true);
    expect(brief.attentionItems.some((a) => a.id === "missing-quotes" || a.id === "over-budget")).toBe(false);
  });

  it("flags tight return timing buffer and missing stay/return on sparse trips", () => {
    const sparse = TripSchema.parse({
      id: "trip-sparse",
      title: "Quick Escape",
      origin: "Pune",
      destination: "Lonavala",
      dates: "Sat–Sun",
      selected: 0,
      members: [{ name: "Dev", going: true, consent: true }],
      options: [
        {
          name: "Draft",
          stay: "",
          rooms: 1,
          nights: 1,
          bus: "Express Bus",
          departure: "18:00",
          transfer: 60,
          buffer: 30,
          end: "17:00", // latest safe end is 16:30 -> 30 min tight
          backup: "",
          itinerary: [],
          prices: [{ label: "Bus", amount: null, unit: "Per person", item: "Return" }],
        },
      ],
      tasks: [],
    });

    const brief = buildTripReviewBrief(sparse, { includeCosts: true });
    expect(brief.readinessLabel).not.toBe("Ready to review");
    expect(brief.attentionItems.some((a) => a.id === "missing-stay")).toBe(true);
    expect(brief.attentionItems.some((a) => a.id === "timing-shortfall")).toBe(true);
    expect(brief.attentionItems.some((a) => a.id === "missing-quotes")).toBe(true);
    const returnCard = brief.highlights.find((h) => h.category === "return");
    expect(returnCard?.tone).toBe("attention");
    expect(returnCard?.badge).toBe("Tight buffer");
  });

  it("does not duplicate backup text in Plan B card, omits hidden tasks, and marks empty quotes as Pending", () => {
    const trip = sampleTrip();
    // Add a hidden task that should not leak into reviewer counts
    trip.tasks.push({
      id: "t-hidden",
      item: "Personal",
      question: "Private organizer note",
      answers: [],
      visible: false,
      frozenStatus: "Open",
    });
    // Clear prices so share is undefined and missing is empty
    trip.options[0].prices = [];

    const brief = buildTripReviewBrief(trip, { includeCosts: true });
    // Hidden task must be excluded from totalChecks
    expect(brief.totalChecks).toBe(2);
    expect(brief.answeredCount).toBe(1);

    // Backup card must show indoor backup as value, and Stay + Route in detail without duplicating Indoor
    const backupCard = brief.highlights.find((h) => h.category === "backup");
    expect(backupCard?.value).toBe("Mall Road cafes & Tibetan Monastery");
    expect(backupCard?.detail).toContain("Stay: Old Manali Guest House");
    expect(backupCard?.detail).toContain("Route: Chandigarh Shatabdi");
    expect(backupCard?.detail).not.toContain("Mall Road cafes");

    // Empty prices must not show "Quoted" badge
    const budgetCard = brief.highlights.find((h) => h.category === "budget");
    expect(budgetCard?.value).toBe("Quotes pending");
    expect(budgetCard?.badge).not.toBe("Quoted");
    expect(budgetCard?.tone).toBe("attention");
  });
});
