import { Plan, Task, Trip } from "../schemas.js";
import { chooseOption, withPlan } from "./cost.js";
import { answerTask } from "./tasks.js";

export function winterChecklistTemplate(): Task[] {
  return [
    { id: "w-1", question: "Does this room have heating?", item: "Stay", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-2", question: "How much is heater rental, including taxes?", item: "Stay", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-3", question: "Will these rooms fit everyone at the quoted rate?", item: "Occupancy", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-4", question: "How far is the stay from the pickup point?", item: "Pickup", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-5", question: "What are the seasonal opening hours?", item: "Outing", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-6", question: "Where can we rent warm clothing?", item: "Outing", owner: "", due: "", required: false, visible: true, answers: [] },
    { id: "w-7", question: "Is there enough time to reach the bus?", item: "Pickup", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-8", question: "What are the cancellation terms?", item: "Stay", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-9", question: "Is our indoor alternative open and affordable?", item: "Outing", owner: "", due: "", required: true, visible: true, answers: [] },
    { id: "w-10", question: "Who will check local road notices before departure?", item: "Return", owner: "", due: "", required: true, visible: true, answers: [] },
  ];
}

export function createSampleManaliTrip(): Trip {
  const first: Plan = {
    name: "Stay A",
    stay: "Stay A",
    rooms: 2,
    nights: 2,
    bus: "Manali to Delhi",
    departure: "17:00",
    outing: "Solang Valley",
    backup: "Lunch and games at the stay",
    itinerary: [
      { day: 1, time: "09:00", title: "Arrive in Manali" },
      { day: 1, time: "12:00", title: "Check in and have lunch" },
      { day: 2, time: "10:00", title: "Solang Valley outing" },
      { day: 3, time: "11:00", title: "Mall Road and lunch" },
      { day: 3, time: "17:00", title: "Bus home to Delhi" },
    ],
    prices: [
      { label: "Rooms", amount: 240000, unit: "Per room/night", date: "18 Dec", link: "", item: "Stay", party: 4, scope: [] },
      { label: "Return bus", amount: 150000, unit: "Per person", date: "18 Dec", link: "", item: "Return", party: 0, scope: [] },
      { label: "Outbound bus", amount: 150000, unit: "Per person", date: "18 Dec", link: "", item: "Other", party: 0, scope: [] },
      { label: "Food and local travel", amount: 220000, unit: "Per person", date: "", link: "", item: "Other", party: 0, scope: [] },
      { label: "Heater rental", amount: null, unit: "Group", date: "", link: "", item: "Stay", party: 0, scope: [] },
    ],
    end: "16:00",
    transfer: 45,
    buffer: 30,
  };

  const cheaper: Plan = {
    ...first,
    name: "Stay B",
    stay: "Stay B",
    prices: first.prices.map((p) => (p.label === "Rooms" ? { ...p, amount: 200000 } : p)),
  };

  const earlier: Plan = {
    ...first,
    name: "Earlier bus",
    departure: "15:30",
    prices: first.prices.map((p) => (p.item === "Return" ? { ...p, amount: null, date: "" } : p)),
    itinerary: first.itinerary.map((s) =>
      s.day === 3 && s.time === "17:00" ? { ...s, time: "15:30" } : s
    ),
  };

  const winter = winterChecklistTemplate();
  const tasks: Task[] = [
    { ...winter[0], id: "t-heat", owner: "Riya" },
    { ...winter[1], id: "t-heater-fee", owner: "Riya", due: "20 Dec" },
    { id: "t-stop", question: "Is the return pickup at the listed stop?", item: "Return", owner: "Aman", due: "21 Dec", required: true, visible: true, answers: [] },
    { ...winter[2], id: "t-occ", owner: "Riya" },
    { ...winter[3], id: "t-pickup", owner: "Dev" },
    { id: "t-fare", question: "What is the return fare?", item: "Return", owner: "Aman", due: "", required: true, visible: true, answers: [] },
    { id: "t-msg", question: "When will I message home?", item: "Personal", owner: "Aanya", due: "", required: true, visible: true, answers: [] },
  ];

  let trip: Trip = {
    id: "trip-manali-demo",
    title: "Manali",
    origin: "Delhi",
    destination: "Manali",
    dates: "26–28 Dec",
    budget: 800000,
    reason: "This is our last winter break together before placements.",
    art: 0,
    category: "Winter",
    members: ["Aanya", "Riya", "Aman", "Dev"].map((name) => ({
      name,
      going: true,
      consent: true,
    })),
    options: [first, cheaper, earlier],
    selected: 0,
    tasks,
    versions: [],
    checkIns: [],
    revision: 1,
  };

  for (let i = 0; i < trip.options.length; i++) {
    trip = withPlan(chooseOption(trip, i), trip.options[i]);
  }
  trip = chooseOption(trip, 0);
  trip = answerTask(trip, "t-heat", {
    text: "Reception says heating is available for an extra fee.",
    source: "Phone",
    date: "18 Dec",
  });
  trip = answerTask(trip, "t-occ", {
    text: "Two rooms for four people at ₹9,600 for both nights.",
    source: "Phone",
    date: "18 Dec",
  });
  trip = answerTask(trip, "t-pickup", {
    text: "About 45 minutes to the listed stop.",
    source: "Local estimate",
    date: "18 Dec",
  });
  trip = answerTask(trip, "t-fare", {
    text: "₹1,500 each for the 17:00 bus.",
    source: "Operator quote",
    date: "18 Dec",
  });
  trip = answerTask(trip, "t-msg", {
    text: "After check-in and before boarding the bus home.",
    source: "Personal plan",
    date: "18 Dec",
  });
  return trip;
}
