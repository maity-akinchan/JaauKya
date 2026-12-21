import {
  chooseOption,
  withPlan,
} from "../engine.js";
import { Member, Plan, Task, Trip } from "../schemas.js";
import { PredefinedTripPlan } from "../v2-schemas.js";
import { SEEDED_SPOTS } from "./spots.js";
import { INDIA_REGIONS } from "./regions.js";

const STARTER_MEMBERS: Member[] = [{ name: "You", going: true, consent: true }];

function finalizeTemplateTrip(trip: Trip): Trip {
  // Town centres are for orientation only. Don't use them as arrival pins for individual stops.
  const starts: Record<string, [number, number]> = {
    "IN-HP": [32.2432, 77.1892], "IN-GA": [15.4909, 73.8278],
    "IN-RJ": [26.9124, 75.7873], "IN-WB": [27.036, 88.2627],
    "IN-KL": [10.0889, 77.0595], "IN-UK": [30.0869, 78.2676],
    "IN-KA": [15.335, 76.46], "IN-UP": [25.3176, 82.9739],
    "IN-LA": [34.1526, 77.5771], "IN-ML": [25.5788, 91.8933],
    "IN-AN": [11.6234, 92.7265], "IN-DL": [28.6139, 77.209],
  };
  const start = starts[trip.regionCode ?? ""];
  const region = INDIA_REGIONS.find(r => r.code === trip.regionCode);
  let current: Trip = {
    ...trip,
    destinationCoords: start ? { lat: start[0], lng: start[1] } : trip.destinationCoords,
    options: trip.options.map(plan => ({
      ...plan,
      prices: plan.prices.map(price => ({ ...price, label: price.label + " (estimate)" })),
      itinerary: plan.itinerary.map(stop => ({
        ...stop,
        mapUrl: stop.mapUrl ?? "https://www.google.com/maps/search/?api=1&query=" +
          encodeURIComponent([stop.title.split(" & ")[0], region?.name, "India"].join(", ")),
      })),
    })),
  };
  for (let i = 0; i < current.options.length; i++) {
    current = withPlan(chooseOption(current, i), current.options[i]);
  }
  return chooseOption(current, 0);
}

function buildStandardTasks(stayQ: string, pickupQ: string, outingQ: string): Task[] {
  return [
    {
      id: "tpl-stay",
      question: stayQ,
      item: "Stay",
      owner: "Group Lead",
      due: "",
      required: true,
      visible: true,
      answers: [],
    },
    {
      id: "tpl-occ",
      question: "Will these rooms fit everyone at the quoted rate?",
      item: "Occupancy",
      owner: "Group Lead",
      due: "",
      required: true,
      visible: true,
      answers: [],
    },
    {
      id: "tpl-pickup",
      question: pickupQ,
      item: "Pickup",
      owner: "",
      due: "",
      required: true,
      visible: true,
      answers: [],
    },
    {
      id: "tpl-return",
      question: "What is the confirmed return departure timing and fare?",
      item: "Return",
      owner: "",
      due: "",
      required: true,
      visible: true,
      answers: [],
    },
    {
      id: "tpl-outing",
      question: outingQ,
      item: "Outing",
      owner: "",
      due: "",
      required: true,
      visible: true,
      answers: [],
    },
  ];
}

function makePlan(opts: {
  name: string;
  stay: string;
  rooms: number;
  nights: number;
  bus: string;
  departure: string;
  outing: string;
  backup: string;
  end: string;
  roomPaise: number;
  returnPaise: number;
  outboundPaise: number;
  foodPaise: number;
  itinerary: Plan["itinerary"];
}): Plan {
  return {
    name: opts.name,
    stay: opts.stay,
    rooms: opts.rooms,
    nights: opts.nights,
    bus: opts.bus,
    departure: opts.departure,
    outing: opts.outing,
    backup: opts.backup,
    itinerary: opts.itinerary,
    prices: [
      {
        label: "Rooms",
        amount: opts.roomPaise,
        unit: "Per room/night",
        date: "",
        link: "",
        item: "Stay",
        party: 0,
        scope: [],
      },
      {
        label: "Return travel",
        amount: opts.returnPaise,
        unit: "Per person",
        date: "",
        link: "",
        item: "Return",
        party: 0,
        scope: [],
      },
      {
        label: "Outbound travel",
        amount: opts.outboundPaise,
        unit: "Per person",
        date: "",
        link: "",
        item: "Other",
        party: 0,
        scope: [],
      },
      {
        label: "Food and local transport",
        amount: opts.foodPaise,
        unit: "Per person",
        date: "",
        link: "",
        item: "Other",
        party: 0,
        scope: [],
      },
    ],
    end: opts.end,
    transfer: 45,
    buffer: 30,
  };
}

function buildFamousTemplates(): PredefinedTripPlan[] {
  const manaliTrip = finalizeTemplateTrip({
    id: "tpl-trip-manali",
    title: "Manali Winter Break",
    origin: "Delhi",
    destination: "Manali",
    dates: "2 nights · Dec–Feb",
    budget: 800000,
    reason: "Hill town winter getaway with Solang Valley excursion and Old Manali cafes.",
    art: 0,
    category: "Winter",
    regionCode: "IN-HP",
    isPredefined: true,
    templateId: "tpl-in-hp-manali",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Old Manali Pine Guesthouse",
        stay: "Old Manali Pine Guesthouse",
        rooms: 1,
        nights: 2,
        bus: "HRTC Volvo Semi-Sleeper (17:00)",
        departure: "17:00",
        outing: "Solang Valley Day Excursion",
        backup: "Old Manali cafes & Hadimba Heritage Walk",
        end: "16:00",
        roomPaise: 240000,
        returnPaise: 150000,
        outboundPaise: 140000,
        foodPaise: 190000,
        itinerary: [
          { day: 1, time: "09:00", title: "Arrive Manali bus stand & check in" },
          { day: 1, time: "14:00", title: "Old Manali riverside walk & lunch" },
          { day: 2, time: "09:30", title: "Solang Valley morning outing" },
          { day: 3, time: "11:00", title: "Mall Road bazaar & café stop" },
          { day: 3, time: "17:00", title: "Board evening Volvo bus to Delhi" },
        ],
      }),
      makePlan({
        name: "Mall Road Snowview Lodge",
        stay: "Mall Road Snowview Lodge",
        rooms: 1,
        nights: 2,
        bus: "HRTC Volvo Semi-Sleeper (17:00)",
        departure: "17:00",
        outing: "Solang Valley Day Excursion",
        backup: "Museum of Himachal Culture & Mall Road cafes",
        end: "15:30",
        roomPaise: 200000,
        returnPaise: 150000,
        outboundPaise: 140000,
        foodPaise: 190000,
        itinerary: [
          { day: 1, time: "09:00", title: "Arrive Manali bus stand & check in" },
          { day: 1, time: "14:00", title: "Mall Road stroll & local Himachali lunch" },
          { day: 2, time: "09:30", title: "Solang Valley morning outing" },
          { day: 3, time: "11:00", title: "Hadimba Temple & craft market" },
          { day: 3, time: "17:00", title: "Board evening Volvo bus to Delhi" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Does the guesthouse include room heating and 24-hour hot water?",
      "How far is the stay from the Manali Volvo boarding point?",
      "What is our indoor backup plan if Solang Valley access is restricted?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const goaTrip = finalizeTemplateTrip({
    id: "tpl-trip-goa",
    title: "Goa Coastal Weekend",
    origin: "Pune / Mumbai",
    destination: "Panaji & Palolem",
    dates: "3 nights · Nov–Feb",
    budget: 950000,
    reason: "Heritage walks in Fontainhas and quiet coastal evenings in South Goa.",
    art: 5,
    category: "Beach",
    regionCode: "IN-GA",
    isPredefined: true,
    templateId: "tpl-in-ga-goa",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Fontainhas + Palolem",
        stay: "Palm Grove Garden Cottages",
        rooms: 1,
        nights: 3,
        bus: "Madgaon to Mumbai Express",
        departure: "18:30",
        outing: "Fontainhas Walk & Fort Aguada",
        backup: "Panaji spice lunch and indoor museum visit",
        end: "16:30",
        roomPaise: 260000,
        returnPaise: 140000,
        outboundPaise: 140000,
        foodPaise: 250000,
        itinerary: [
          { day: 1, time: "10:00", title: "Fontainhas lane walk & cafe lunch" },
          { day: 2, time: "09:30", title: "Fort Aguada ramparts & Divar ferry" },
          { day: 3, time: "10:30", title: "South Goa Palolem shoreline" },
          { day: 4, time: "18:30", title: "Train/bus departure home" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Does the stay include early check-in and AC rooms?",
      "How far is the stay from Madgaon / Thivim station?",
      "Are scooter or cab rentals confirmed for the group?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const jaipurTrip = finalizeTemplateTrip({
    id: "tpl-trip-jaipur",
    title: "Jaipur Heritage Circuit",
    origin: "Delhi",
    destination: "Jaipur",
    dates: "2 nights · Oct–Mar",
    budget: 700000,
    reason: "Sandstone forts, Pink City craft bazaars, and courtyard haveli dinners.",
    art: 9,
    category: "Heritage",
    regionCode: "IN-RJ",
    isPredefined: true,
    templateId: "tpl-in-rj-jaipur",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Bani Park Haveli",
        stay: "Heritage Courtyard Haveli",
        rooms: 1,
        nights: 2,
        bus: "Jaipur to Delhi Shatabdi",
        departure: "17:50",
        outing: "Amer Fort & Jantar Mantar",
        backup: "Albert Hall Museum and Johari Bazaar arcade",
        end: "16:15",
        roomPaise: 220000,
        returnPaise: 110000,
        outboundPaise: 110000,
        foodPaise: 200000,
        itinerary: [
          { day: 1, time: "10:00", title: "Hawa Mahal & Pink City walk" },
          { day: 2, time: "08:30", title: "Amer Fort & Panna Meena stepwell" },
          { day: 3, time: "11:00", title: "Jantar Mantar & textile bazaar" },
          { day: 3, time: "17:50", title: "Return train to Delhi" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Are breakfast and courtyard rooms included in the haveli quote?",
      "How long is the cab transfer from Jaipur Junction?",
      "Did everyone get the composite monument entry pass?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const darjeelingTrip = finalizeTemplateTrip({
    id: "tpl-trip-darjeeling",
    title: "Darjeeling Tea Hills",
    origin: "Kolkata / NJP",
    destination: "Darjeeling",
    dates: "3 nights · Oct–Mar",
    budget: 820000,
    reason: "Heritage tea estates, Chowrasta bookshops, and mountain rail joyrides.",
    art: 5,
    category: "Hills",
    regionCode: "IN-WB",
    isPredefined: true,
    templateId: "tpl-in-wb-darjeeling",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Mall Road Ridge Stay",
        stay: "Cedar View Heritage Lodge",
        rooms: 1,
        nights: 3,
        bus: "NJP Overnight Express",
        departure: "20:00",
        outing: "Happy Valley Tea Estate & Batasia Loop",
        backup: "Himalayan Mountaineering Museum & Glenary's",
        end: "15:30",
        roomPaise: 210000,
        returnPaise: 120000,
        outboundPaise: 120000,
        foodPaise: 190000,
        itinerary: [
          { day: 1, time: "12:00", title: "Arrive via Kurseong & Chowrasta walk" },
          { day: 2, time: "09:00", title: "Happy Valley tea estate tasting" },
          { day: 3, time: "10:00", title: "Batasia Loop joyride & Ghoom Monastery" },
          { day: 4, time: "14:00", title: "Drive down to NJP station" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Does the hilltop lodge provide room heaters and hot water?",
      "Is the shared cab from NJP confirmed with buffer for hill traffic?",
      "Are Batasia Loop toy-train tickets booked in advance?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const keralaTrip = finalizeTemplateTrip({
    id: "tpl-trip-kerala",
    title: "Kerala Backwaters & Munnar",
    origin: "Kochi",
    destination: "Munnar & Alleppey",
    dates: "3 nights · Sep–Mar",
    budget: 960000,
    reason: "Misty tea slopes in Munnar paired with tranquil backwater canals.",
    art: 1,
    category: "Nature",
    regionCode: "IN-KL",
    isPredefined: true,
    templateId: "tpl-in-kl-backwaters",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Tea Hills + Canal Boat",
        stay: "Munnar Mist Homestay & Alleppey Villa",
        rooms: 1,
        nights: 3,
        bus: "Ernakulam Evening Train",
        departure: "19:15",
        outing: "Kolukkumalai Ridge & Shikara Cruise",
        backup: "Fort Kochi spice cafes & Folklore Museum",
        end: "16:45",
        roomPaise: 250000,
        returnPaise: 130000,
        outboundPaise: 130000,
        foodPaise: 220000,
        itinerary: [
          { day: 1, time: "10:00", title: "Drive from Kochi to Munnar tea slopes" },
          { day: 2, time: "08:00", title: "Kolukkumalai ridge & tea museum" },
          { day: 3, time: "11:30", title: "Alleppey canal shikara cruise" },
          { day: 4, time: "15:00", title: "Fort Kochi heritage lunch & station drop" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Are separate rooms confirmed in both Munnar and Alleppey?",
      "How long is the drive from Alleppey back to Ernakulam station?",
      "Is the morning shikara boat slot reserved with life jackets?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const rishikeshTrip = finalizeTemplateTrip({
    id: "tpl-trip-rishikesh",
    title: "Rishikesh & Mussoorie",
    origin: "Delhi",
    destination: "Rishikesh & Landour",
    dates: "3 nights · Mar–Jun, Sep–Nov",
    budget: 740000,
    reason: "Riverside cafes in Tapovan and deodar walking loops in Landour.",
    art: 4,
    category: "Hills",
    regionCode: "IN-UK",
    isPredefined: true,
    templateId: "tpl-in-uk-rishikesh",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Tapovan + Landour Loop",
        stay: "Tapovan River Terrace & Landour Cottage",
        rooms: 1,
        nights: 3,
        bus: "Dehradun Shatabdi Express",
        departure: "17:00",
        outing: "Ganga Aarti & Landour Chakkar",
        backup: "Cafe reading afternoon in Tapovan",
        end: "15:00",
        roomPaise: 200000,
        returnPaise: 110000,
        outboundPaise: 110000,
        foodPaise: 180000,
        itinerary: [
          { day: 1, time: "11:00", title: "Arrive Haridwar & settle in Tapovan" },
          { day: 2, time: "09:00", title: "Riverfront walk & Beatles Ashram" },
          { day: 3, time: "10:30", title: "Drive to Landour Char Dukan loop" },
          { day: 4, time: "17:00", title: "Board evening train from Dehradun" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Is parking or shuttle pickup included for Tapovan and Landour?",
      "What time should we leave Landour to reach Dehradun station comfortably?",
      "Are Triveni Ghat aarti timings noted for the group?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const hampiCoorgTrip = finalizeTemplateTrip({
    id: "tpl-trip-hampi-coorg",
    title: "Hampi & Coorg",
    origin: "Bengaluru",
    destination: "Hampi & Madikeri",
    dates: "4 nights · Oct–Mar",
    budget: 920000,
    reason: "UNESCO stone chariots in Hampi combined with shade-grown coffee estates.",
    art: 10,
    category: "Heritage",
    regionCode: "IN-KA",
    isPredefined: true,
    templateId: "tpl-in-ka-hampi-coorg",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Boulders & Coffee Estates",
        stay: "Hampi Heritage Lodge & Madikeri Homestay",
        rooms: 1,
        nights: 4,
        bus: "Mysuru–Bengaluru Express",
        departure: "18:00",
        outing: "Vittala Temple & Coffee Estate Walk",
        backup: "Kodava lunch and Mysuru craft gallery",
        end: "16:00",
        roomPaise: 210000,
        returnPaise: 120000,
        outboundPaise: 120000,
        foodPaise: 210000,
        itinerary: [
          { day: 1, time: "08:30", title: "Vittala Temple & Stone Chariot" },
          { day: 2, time: "09:00", title: "Virupaksha & Hemakuta boulders" },
          { day: 3, time: "13:00", title: "Check into Madikeri coffee estate" },
          { day: 4, time: "10:00", title: "Abbey Falls & estate tasting walk" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Does the Madikeri homestay include breakfast and dinner?",
      "Are Hosapete train tickets and cab transfers aligned?",
      "Is an electric rickshaw reserved for Hampi monument visits?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const varanasiTrip = finalizeTemplateTrip({
    id: "tpl-trip-varanasi",
    title: "Varanasi & Sarnath",
    origin: "Delhi / Lucknow",
    destination: "Varanasi",
    dates: "2 nights · Oct–Mar",
    budget: 640000,
    reason: "Sunrise river ghats, classical music lanes, and calm Sarnath stupas.",
    art: 3,
    category: "Spiritual",
    regionCode: "IN-UP",
    isPredefined: true,
    templateId: "tpl-in-up-varanasi",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Assi Ghat Heritage Stay",
        stay: "Assi Ghat Courtyard Guesthouse",
        rooms: 1,
        nights: 2,
        bus: "Vande Bharat Express",
        departure: "15:00",
        outing: "Sunrise Ghat Walk & Sarnath Museum",
        backup: "Banarasi weaving studio visit",
        end: "13:30",
        roomPaise: 190000,
        returnPaise: 140000,
        outboundPaise: 140000,
        foodPaise: 150000,
        itinerary: [
          { day: 1, time: "16:30", title: "Assi Ghat stroll & evening aarti" },
          { day: 2, time: "06:00", title: "Morning river boat & kachori breakfast" },
          { day: 2, time: "14:00", title: "Sarnath Dhamek Stupa & museum" },
          { day: 3, time: "15:00", title: "Return train from Varanasi Junction" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "How close is the guesthouse to vehicle drop-off near Assi Ghat?",
      "Which railway station (BSB vs Banaras) does our return train depart from?",
      "Are Sarnath Archaeological Museum closing days checked (closed Fridays)?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const ladakhTrip = finalizeTemplateTrip({
    id: "tpl-trip-ladakh",
    title: "Leh-Ladakh Monasteries",
    origin: "Delhi",
    destination: "Leh & Nubra",
    dates: "5 nights · May–Sep",
    budget: 1450000,
    reason: "Acclimatized town walks, cliffside gompas, and Indus valley monasteries.",
    art: 0,
    category: "Hills",
    regionCode: "IN-LA",
    isPredefined: true,
    templateId: "tpl-in-la-ladakh",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Leh + Thiksey + Nubra",
        stay: "Leh Apricot Courtyard Homestay",
        rooms: 1,
        nights: 5,
        bus: "Leh Morning Flight Return",
        departure: "09:30",
        outing: "Thiksey Monastery & Diskit Valley",
        backup: "Leh Old Town heritage walk & Central Asian Museum",
        end: "18:00",
        roomPaise: 240000,
        returnPaise: 450000,
        outboundPaise: 450000,
        foodPaise: 240000,
        itinerary: [
          { day: 1, time: "11:00", title: "Rest & gentle Leh market walk" },
          { day: 2, time: "09:30", title: "Leh Palace & Shanti Stupa" },
          { day: 3, time: "08:30", title: "Thiksey & Hemis Monastery circuit" },
          { day: 4, time: "08:00", title: "Nubra Valley & Diskit Monastery" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Does the homestay include heated rooms and extra blankets?",
      "Are Inner Line Permits arranged a day before Nubra Valley?",
      "Have we kept Days 1 and 2 light for altitude acclimatization?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const shillongTrip = finalizeTemplateTrip({
    id: "tpl-trip-shillong",
    title: "Shillong & Sohra",
    origin: "Guwahati",
    destination: "Shillong & Cherrapunji",
    dates: "3 nights · Oct–May",
    budget: 840000,
    reason: "Acoustic hill cafes, plateau waterfalls, and limestone canyon trails.",
    art: 4,
    category: "Nature",
    regionCode: "IN-ML",
    isPredefined: true,
    templateId: "tpl-in-ml-shillong",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Laitumkhrah + Sohra",
        stay: "Pine Cottage Shillong",
        rooms: 1,
        nights: 3,
        bus: "Guwahati Evening Return",
        departure: "19:30",
        outing: "Nohkalikai Overlook & Dawki River",
        backup: "Don Bosco Cultural Museum & Laitumkhrah cafes",
        end: "15:00",
        roomPaise: 220000,
        returnPaise: 130000,
        outboundPaise: 130000,
        foodPaise: 200000,
        itinerary: [
          { day: 1, time: "11:00", title: "Drive from Guwahati & Ward's Lake" },
          { day: 2, time: "08:30", title: "Sohra waterfalls & Mawsmai Cave" },
          { day: 3, time: "09:00", title: "Mawlynnong & Dawki riverside" },
          { day: 4, time: "14:00", title: "Police Bazaar crafts & Guwahati drop" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Are breakfast and cab parking included at the Shillong cottage?",
      "Is the Guwahati airport/station cab timed with hill traffic buffer?",
      "Are walking shoes packed for stone steps at Nohkalikai?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const andamanTrip = finalizeTemplateTrip({
    id: "tpl-trip-andaman",
    title: "Andaman Islands Escape",
    origin: "Chennai / Kolkata",
    destination: "Port Blair & Swaraj Dweep",
    dates: "4 nights · Nov–Apr",
    budget: 1380000,
    reason: "Coral lagoons, Radhanagar coastal walks, and historic Cellular Jail.",
    art: 6,
    category: "Island",
    regionCode: "IN-AN",
    isPredefined: true,
    templateId: "tpl-in-an-andaman",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Port Blair + Havelock",
        stay: "Padauk Lagoon Resort",
        rooms: 1,
        nights: 4,
        bus: "Port Blair Return Flight",
        departure: "14:30",
        outing: "Radhanagar Beach & Cellular Jail",
        backup: "Samudrika Marine Museum & Aberdeen Bazaar",
        end: "11:00",
        roomPaise: 280000,
        returnPaise: 380000,
        outboundPaise: 380000,
        foodPaise: 220000,
        itinerary: [
          { day: 1, time: "14:00", title: "Cellular Jail & Marina Park" },
          { day: 2, time: "08:30", title: "Morning ferry to Swaraj Dweep" },
          { day: 3, time: "09:00", title: "Elephant Beach reef & Radhanagar" },
          { day: 4, time: "10:00", title: "Return ferry to Port Blair" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Does the island resort include jetty pickup and drop?",
      "Are morning catamaran tickets booked between Port Blair and Swaraj Dweep?",
      "Did we leave one buffer night in Port Blair before the return flight?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  const delhiTrip = finalizeTemplateTrip({
    id: "tpl-trip-delhi",
    title: "Old & New Delhi Explorer",
    origin: "Jaipur / Agra / Local",
    destination: "New Delhi & Old Delhi",
    dates: "2 nights · Oct–Mar",
    budget: 580000,
    reason: "Mughal garden tombs, Chandni Chowk spice walks, and Lodhi art lanes.",
    art: 9,
    category: "Heritage",
    regionCode: "IN-DL",
    isPredefined: true,
    templateId: "tpl-in-dl-delhi",
    members: STARTER_MEMBERS,
    options: [
      makePlan({
        name: "Central Metro Heritage",
        stay: "Lodhi Neighborhood Boutique Stay",
        rooms: 1,
        nights: 2,
        bus: "New Delhi Evening Departure",
        departure: "18:00",
        outing: "Humayun's Tomb & Chandni Chowk",
        backup: "National Museum & Crafts Museum cafe",
        end: "16:00",
        roomPaise: 220000,
        returnPaise: 90000,
        outboundPaise: 90000,
        foodPaise: 170000,
        itinerary: [
          { day: 1, time: "09:30", title: "Humayun's Tomb & Sunder Nursery" },
          { day: 2, time: "09:00", title: "Old Delhi spice walk & Red Fort" },
          { day: 2, time: "15:30", title: "Lodhi Colony art murals & cafe" },
          { day: 3, time: "11:00", title: "Qutub Minar & Mehrauli stroll" },
        ],
      }),
    ],
    selected: 0,
    tasks: buildStandardTasks(
      "Is the stay within walking distance of a Metro station?",
      "Are Metro smart cards or QR passes ready for the group?",
      "Did we check Monday monument closures (Red Fort & National Museum)?"
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });

  return [
    {
      templateId: "tpl-in-hp-manali",
      regionCode: "IN-HP",
      tagline: "Classic 3-day hill town break with stay comparisons & return buffer",
      trip: manaliTrip,
    },
    {
      templateId: "tpl-in-ga-goa",
      regionCode: "IN-GA",
      tagline: "Latin quarters in Panaji paired with quiet South Goa beaches",
      trip: goaTrip,
    },
    {
      templateId: "tpl-in-rj-jaipur",
      regionCode: "IN-RJ",
      tagline: "Amber Fort, Jantar Mantar, and Pink City craft markets",
      trip: jaipurTrip,
    },
    {
      templateId: "tpl-in-wb-darjeeling",
      regionCode: "IN-WB",
      tagline: "Heritage tea estates, Chowrasta lanes, and mountain rail views",
      trip: darjeelingTrip,
    },
    {
      templateId: "tpl-in-kl-backwaters",
      regionCode: "IN-KL",
      tagline: "Highland tea slopes in Munnar and tranquil Alleppey canals",
      trip: keralaTrip,
    },
    {
      templateId: "tpl-in-uk-rishikesh",
      regionCode: "IN-UK",
      tagline: "Riverfront mornings in Rishikesh and deodar walks in Landour",
      trip: rishikeshTrip,
    },
    {
      templateId: "tpl-in-ka-hampi-coorg",
      regionCode: "IN-KA",
      tagline: "Boulder heritage ruins in Hampi and coffee-estate stays in Coorg",
      trip: hampiCoorgTrip,
    },
    {
      templateId: "tpl-in-up-varanasi",
      regionCode: "IN-UP",
      tagline: "Sunrise ghats in Varanasi paired with peaceful Sarnath stupas",
      trip: varanasiTrip,
    },
    {
      templateId: "tpl-in-la-ladakh",
      regionCode: "IN-LA",
      tagline: "Acclimatized Indus valley monasteries and high-altitude lakes",
      trip: ladakhTrip,
    },
    {
      templateId: "tpl-in-ml-shillong",
      regionCode: "IN-ML",
      tagline: "Hill music cafes in Shillong and canyon overlooks in Sohra",
      trip: shillongTrip,
    },
    {
      templateId: "tpl-in-an-andaman",
      regionCode: "IN-AN",
      tagline: "Island ferry hops between Port Blair and Radhanagar Beach",
      trip: andamanTrip,
    },
    {
      templateId: "tpl-in-dl-delhi",
      regionCode: "IN-DL",
      tagline: "Metro-connected heritage monuments, gardens, and Old Delhi lanes",
      trip: delhiTrip,
    },
  ];
}

export const PREDEFINED_TRIP_TEMPLATES: readonly PredefinedTripPlan[] = buildFamousTemplates();

const MACRO_ZONE_TO_CATEGORY: Record<string, string> = {
  North: "Hills",
  South: "Heritage",
  East: "Culture",
  West: "Heritage",
  Northeast: "Nature",
  Central: "Heritage",
  Islands: "Island",
};

/**
 * Deterministically builds a starter Trip for any of the 36 Indian states or UTs.
 * Returns the famous predefined template when one matches `regionCode`, or synthesizes
 * a clean region-specific starter plan using the region's highlights and seasonal range.
 */
export function createTripFromRegionTemplate(regionCode: string): Trip {
  const normalized = regionCode.trim().toUpperCase();
  const exact = PREDEFINED_TRIP_TEMPLATES.find((t) => t.regionCode === normalized);
  if (exact) {
    return structuredClone(exact.trip);
  }

  const region = INDIA_REGIONS.find((r) => r.code === normalized);
  if (!region) {
    throw new Error(`Unknown Indian region code: ${regionCode}`);
  }

  const [first, second] = SEEDED_SPOTS.filter(spot => spot.regionCode === region.code && spot.coordinates);
  const firstHighlight = first?.name ?? region.highlights[0] ?? region.capital;
  const secondHighlight = second?.name ?? region.highlights[1] ?? region.capital;
  const pin = (spot: typeof first) => spot?.coordinates ? {
    latitude: spot.coordinates.lat, longitude: spot.coordinates.lng, placeId: spot.id,
    mapUrl: "https://www.google.com/maps/search/?api=1&query=" + spot.coordinates.lat + "," + spot.coordinates.lng,
  } : {};
  const thirdHighlight = region.highlights[2] ?? "Local Craft Bazaar";

  const starterPlan = makePlan({
    name: `${region.capital} Heritage Option`,
    stay: "",
    rooms: 1,
    nights: 2,
    bus: "",
    departure: "17:30",
    outing: `${firstHighlight} & ${secondHighlight}`,
    backup: `${thirdHighlight} and regional lunch spot`,
    end: "15:45",
    roomPaise: 200000,
    returnPaise: 120000,
    outboundPaise: 120000,
    foodPaise: 180000,
    itinerary: [
      { day: 1, time: "10:30", title: `Arrive in ${region.capital} & check in` },
      { day: 1, time: "16:00", title: firstHighlight, ...pin(first) },
      { day: 2, time: "09:30", title: secondHighlight, ...pin(second) },
      { day: 3, time: "11:00", title: `${thirdHighlight} & local lunch` },
      { day: 3, time: "17:30", title: `Depart ${region.capital}` },
    ],
  });

  return finalizeTemplateTrip({
    id: `tpl-trip-${region.slug}`,
    title: `${region.name} Explorer`,
    origin: "",
    destinationCoords: first?.coordinates,
    destination: `${first?.city || firstHighlight}, ${region.name}`,
    dates: `2 nights · ${region.bestMonths}`,
    budget: 760000,
    reason: region.tagline,
    art: region.artIndex % 4,
    category: MACRO_ZONE_TO_CATEGORY[region.macroZone] ?? "Heritage",
    regionCode: region.code,
    isPredefined: true,
    templateId: `tpl-${region.code.toLowerCase()}`,
    members: STARTER_MEMBERS,
    options: [starterPlan],
    selected: 0,
    tasks: buildStandardTasks(
      `Does the ${region.capital} stay include breakfast and early luggage storage?`,
      `How far is the stay from the main ${region.capital} transit hub?`,
      `Are local entry timings confirmed for ${firstHighlight} and ${secondHighlight}?`
    ),
    versions: [],
    checkIns: [],
    revision: 1,
  });
}
