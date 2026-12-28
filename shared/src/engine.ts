import {
  Answer,
  ConcernAnalysis,
  CostBreakdown,
  Feedback,
  Plan,
  Price,
  Task,
  Trip,
  TripDiff,
  Version,
} from "./schemas.js";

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

function arrayEquals(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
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

export function computeTaskScope(trip: Trip, task: Task): string[] {
  const plan = activePlan(trip);
  const linked =
    task.item === "Occupancy"
      ? plan.prices.filter((pr) => pr.item === "Stay" && pr.party > 0)
      : task.item === "Return"
        ? plan.prices.filter((pr) => pr.item === "Return")
        : [];
  const amounts = linked.flatMap((pr) => [
    pr.label,
    String(pr.amount),
    pr.unit,
    pr.date,
  ]);
  return [task.question, task.item, ...computeFacts(trip, task.item), ...amounts];
}

export function isExpiredDate(value: string, today: Date = new Date()): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!isoMatch) return true;
  const target = new Date(
    Number(isoMatch[1]),
    Number(isoMatch[2]) - 1,
    Number(isoMatch[3])
  );
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Number.isNaN(target.getTime()) || target < startOfToday;
}

export function evaluateTaskStatus(trip: Trip, task: Task, today: Date = new Date()): string {
  if (task.frozenStatus) return task.frozenStatus;
  const latest = task.answers[task.answers.length - 1];
  if (!latest) return "Open";
  if (!arrayEquals(computeTaskScope(trip, task), latest.scope) || isExpiredDate(latest.expiry, today)) {
    return "Check again";
  }
  return latest.result;
}

export function openTasks(trip: Trip, today: Date = new Date()): Task[] {
  return trip.tasks.filter((task) => evaluateTaskStatus(trip, task, today) !== "Answered");
}

export function answerTask(
  trip: Trip,
  taskId: string,
  input: {
    text: string;
    source?: string;
    date?: string;
    result?: string;
    expiry?: string;
    owner?: string;
  }
): Trip {
  const target = trip.tasks.find((t) => t.id === taskId);
  if (!target) return trip;
  const record: Answer = {
    text: input.text,
    source: input.source ?? "",
    date: input.date ?? formatNow(),
    result: input.result ?? "Answered",
    expiry: input.expiry ?? "",
    owner: input.owner ?? target.owner,
    scope: computeTaskScope(trip, target),
  };
  return {
    ...trip,
    tasks: trip.tasks.map((t) =>
      t.id === taskId ? { ...t, answers: [...t.answers, record] } : t
    ),
  };
}

/** Deterministic "What Changed?" diff between two trip revisions or plan options. */
export function computeDiff(oldTrip: Trip, newTrip: Trip, today: Date = new Date()): TripDiff {
  const changed: string[] = [];
  const oldPlan = activePlan(oldTrip);
  const newPlan = activePlan(newTrip);

  const pushChange = (label: string, before: unknown, after: unknown) => {
    const b = String(before ?? "");
    const a = String(after ?? "");
    if (b !== a) {
      changed.push(`${label} · ${b.trim() || "Pending"} → ${a.trim() || "Pending"}`);
    }
  };

  pushChange("Dates", oldTrip.dates, newTrip.dates);
  pushChange("From", oldTrip.origin, newTrip.origin);
  pushChange("Destination", oldTrip.destination, newTrip.destination);
  pushChange(
    "Travelers",
    goingMembers(oldTrip).map((m) => m.name).join(", "),
    goingMembers(newTrip).map((m) => m.name).join(", ")
  );
  pushChange("Stay", oldPlan.stay, newPlan.stay);
  pushChange("Rooms", oldPlan.rooms, newPlan.rooms);
  pushChange("Nights", oldPlan.nights, newPlan.nights);
  pushChange("Return", oldPlan.bus, newPlan.bus);
  pushChange("Departure", oldPlan.departure, newPlan.departure);
  pushChange("Outing", oldPlan.outing, newPlan.outing);
  pushChange("Finish", oldPlan.end, newPlan.end);
  pushChange("Transfer (min)", oldPlan.transfer, newPlan.transfer);
  pushChange("Buffer (min)", oldPlan.buffer, newPlan.buffer);
  pushChange("Backup", oldPlan.backup, newPlan.backup);

  if (JSON.stringify(oldPlan.itinerary) !== JSON.stringify(newPlan.itinerary)) {
    changed.push("Daily itinerary updated");
  }
  pushChange("Target", formatMoney(oldTrip.budget), formatMoney(newTrip.budget));

  const beforeCost = calculateCost(oldTrip);
  const afterCost = calculateCost(newTrip);
  const prevShare = beforeCost.shares[0];
  const currShare = afterCost.shares[0];
  if (prevShare !== undefined && currShare !== undefined && prevShare !== currShare) {
    const delta = currShare - prevShare;
    const sign = delta > 0 ? "+" : "";
    changed.push(`Known share · ${formatMoney(currShare)} (${sign}${formatMoney(delta)})`);
  }
  if (!arrayEquals(beforeCost.missing, afterCost.missing)) {
    changed.push(`Missing prices · ${afterCost.missing.join(", ") || "None"}`);
  }
  if (JSON.stringify(oldPlan.prices) !== JSON.stringify(newPlan.prices) && prevShare === currShare) {
    changed.push("Cost breakdown updated");
  }

  const again: string[] = [];
  const still: string[] = [];
  for (const task of newTrip.tasks) {
    const prior = oldTrip.tasks.find((t) => t.id === task.id);
    const status = evaluateTaskStatus(newTrip, task, today);
    const latestAnswer = task.answers[task.answers.length - 1];
    const priorAnswer = prior?.answers[prior.answers.length - 1];

    if (status === "Check again") {
      again.push(task.question);
    } else if (!prior) {
      changed.push(`Added · ${task.question}`);
    } else if (
      JSON.stringify(latestAnswer) !== JSON.stringify(priorAnswer) ||
      status !== evaluateTaskStatus(oldTrip, prior, today)
    ) {
      changed.push(`${task.question} · ${latestAnswer?.text || status}`);
    } else if (task.owner !== prior.owner || task.due !== prior.due) {
      changed.push(`${task.question} · ${task.owner} ${task.due}`.trim());
    } else if (status === "Answered") {
      still.push(task.question);
    }
  }

  for (const oldTask of oldTrip.tasks) {
    if (!newTrip.tasks.some((t) => t.id === oldTask.id)) {
      changed.push(`Removed · ${oldTask.question}`);
    }
  }

  return { changed, again, still };
}

/**
 * Privacy-boundary projection: only 1 active option, consented friend names,
 * visible checklist summaries, and no private links or internal notes cross to parents.
 */
export function withoutPlanCosts(plan: Plan): Plan {
  return {
    ...plan,
    prices: [],
    itinerary: plan.itinerary.map(({ cost, ...stop }) => stop),
    places: plan.places?.map(place => ({ ...place, quotedAmountPaise: null })),
  };
}

export function projectFamilyVersion(
  trip: Trip,
  opts: {
    recipient?: string;
    recipientEmail?: string;
    recipientSub?: string;
    note?: string;
    promise?: string;
    names?: boolean;
    costs?: boolean;
    date?: string;
  } = {}
): { trip: Trip; version: Version } {
  const recipient = opts.recipient?.trim() || "Mum";
  const note = opts.note ?? trip.reason;
  const promise = opts.promise ?? "";
  const names = opts.names ?? true;
  const costs = opts.costs ?? true;
  const date = opts.date ?? formatNow();

  const people = goingMembers(trip);
  const group = people.map((person, i) => ({
    name: names && person.consent ? person.name : `Traveler ${i + 1}`,
    going: true,
    consent: person.consent,
  }));

  const alias = (name: string): string => {
    if (!name.trim()) return "";
    const idx = people.findIndex((p) => p.name === name);
    return idx >= 0 ? group[idx].name : "Group member";
  };

  const summaries: Task[] = trip.tasks
    .filter((task) => task.visible && (costs || task.item !== "Budget"))
    .map((task) => {
      const state = evaluateTaskStatus(trip, task);
      const latest = task.answers[task.answers.length - 1];
      const safeAnswer =
        latest && state !== "Check again" && costs
          ? [
              {
                ...latest,
                owner: alias(latest.owner),
                scope: [],
                source: "",
              },
            ]
          : [];
      return {
        ...task,
        owner: alias(task.owner),
        frozenStatus: state,
        answers: safeAnswer,
      };
    });

  const currentPlan = activePlan(trip);
  const safePrices: Price[] = costs
    ? currentPlan.prices.map((pr) => ({
        ...pr,
        link: "",
        scope: [],
        amount: calculateAmount(trip, pr) === null ? null : pr.amount,
      }))
    : [];

  const snapshot: Trip = {
    ...trip,
    members: group,
    tasks: summaries,
    options: [costs ? { ...currentPlan, prices: safePrices } : withoutPlanCosts(currentPlan)],
    budget: costs ? trip.budget : 0,
    selected: 0,
    versions: [],
    reason: note,
    checkIns: [],
  };

  const number = trip.versions.reduce((max, v) => Math.max(max, v.number), 0) + 1;
  const version: Version = {
    number,
    recipient,
    recipientEmail: opts.recipientEmail,
    recipientSub: opts.recipientSub,
    note,
    promise,
    date,
    trip: snapshot,
    feedback: [],
    revoked: false,
    costs,
  };

  return {
    trip: { ...trip, versions: [...trip.versions, version] },
    version,
  };
}

export function respondToVersion(trip: Trip, versionNumber: number, feedback: Feedback): Trip {
  return {
    ...trip,
    versions: trip.versions.map((v) =>
      v.number === versionNumber && !v.revoked
        ? { ...v, feedback: [...v.feedback, feedback] }
        : v
    ),
  };
}

export function revokeVersion(trip: Trip, versionNumber: number): Trip {
  return {
    ...trip,
    versions: trip.versions.map((v) =>
      v.number === versionNumber ? { ...v, revoked: true } : v
    ),
  };
}

/**
 * Deterministic multilingual fallback concern matcher (Hindi, Bengali, English, Hinglish).
 * Used when Bedrock is unavailable or in local Demo Mode — never fabricates answers.
 */
export function matchConcernLocally(
  trip: Trip,
  question: string,
  language: "hi-IN" | "en-IN" | "bn-IN" | "hinglish" = "en-IN"
): ConcernAnalysis {
  const q = question.toLowerCase();
  const plan = activePlan(trip);
  const timing = evaluateTimingShortfall(plan);

  const keywordGroups: Array<{
    item: string;
    queryTerms: string[];
    taskTerms: string[];
    fallbackQuestion: string;
  }> = [
    {
      item: "Stay",
      queryTerms: ["heater", "heating", "thand", "ठंड", "ঠান্ডা", "হিটার", "गरम"],
      taskTerms: ["heat", "heater", "heating"],
      fallbackQuestion: "Does the room include heating and what is the extra charge?",
    },
    {
      item: "Stay",
      queryTerms: ["cancel", "cancellation", "refund"],
      taskTerms: ["cancel"],
      fallbackQuestion: "What are the stay cancellation terms?",
    },
    {
      item: "Return",
      queryTerms: ["fare", "ticket", "kiraya", "ভাড়া", "price", "bus"],
      taskTerms: ["fare", "return", "bus"],
      fallbackQuestion: "What is the confirmed return bus timing and fare?",
    },
    {
      item: "Pickup",
      queryTerms: ["pickup", "stop", "distance", "door", "दूर", "কত দূর"],
      taskTerms: ["pickup", "stop", "far", "bus"],
      fallbackQuestion: "How far is the stay from the pickup point?",
    },
    {
      item: "Occupancy",
      queryTerms: ["fit", "occupancy", "share", "kitne log", "কজন"],
      taskTerms: ["fit", "rooms", "quoted"],
      fallbackQuestion: "Will the quoted rooms fit everyone in the group?",
    },
    {
      item: "Outing",
      queryTerms: ["solang", "snow", "barf", "बर्फ", "backup", "indoor"],
      taskTerms: ["outing", "backup", "indoor", "opening", "warm"],
      fallbackQuestion: "What is the indoor backup if the outing is skipped?",
    },
  ];

  // Preserve the actual request, including its language and time. A time
  // mentioned in a question is not necessarily a new deadline.
  const mentionsEarlierTime =
    /(?:return|come back|be back|reach home|finish|leave|वापस|लौट|wapas|ফিরে|ফেরো|ফিরতে)/i.test(q) &&
    /(?:earlier|before|by |\d|dark|andhera|shaam|paanch|chaar|पहले|बजे|মধ্যে|সন্ধ্যা|আগে)/i.test(q);

  if (mentionsEarlierTime && plan.departure) {
    const preview = {
      field: "Return / Finish time",
      currentValue: plan.end ? `Finish ${plan.end} · Bus ${plan.departure}` : `Bus ${plan.departure}`,
      requestedValue: question.trim(),
      impactNote:
        timing.shortBy && timing.shortBy > 0
          ? `Current plan is already short by ${timing.shortBy} min (finish by ${timing.latestEnd}). Existing return fare quote must be rechecked if bus timing changes.`
          : "Changing the return bus timing will reopen the return fare quote and pickup timing check.",
    };
    return {
      language,
      groundingStatus: timing.shortBy ? "TIMING_CONFLICT" : "UNCONFIRMED",
      answerSummary:
        language === "bn-IN"
          ? `বর্তমান রিটার্ন বাস ${plan.departure}-এ। সময় বদলালে ভাড়ার কোটেশন ও আউটিং সময় আবার যাচাই করতে হবে।`
          : language === "hi-IN" || language === "hinglish"
            ? `Abhi return bus ${plan.departure} ki hai. Agar time badalta hai toh naya bus quote aur outing finish time dobara check karna hoga.`
            : `The planned return service departs at ${plan.departure}. A different time would need a fresh quote and a check of the last outing.`,
      citations: [],
      suggestedChecklistTask: {
        question: "Recheck return bus quote and finish time for earlier arrival",
        item: "Return",
      },
      suggestedChangePreview: preview,
      modelSource: "deterministic-fallback",
    };
  }

  const matchedGroup = keywordGroups.find((g) => g.queryTerms.some((term) => q.includes(term)));
  const candidates = matchedGroup
    ? trip.tasks.filter(
        (t) =>
          t.item === matchedGroup.item &&
          matchedGroup.taskTerms.some((term) => t.question.toLowerCase().includes(term))
      )
    : trip.tasks.filter((t) =>
        t.question
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, "")
          .split(/\s+/)
          .filter((w) => w.length > 4 && !["there", "about", "where", "which", "their", "would", "could", "should", "hotel", "rooms"].includes(w))
          .some((word) => q.includes(word))
      );

  const answered = candidates.filter((t) => evaluateTaskStatus(trip, t) === "Answered" && t.answers.at(-1)?.text.trim());
  if (answered.length > 0) {
    const citations = answered
      .map((t) => {
        const a = t.answers[t.answers.length - 1];
        if (!a) return null;
        return {
          taskId: t.id,
          question: t.question,
          answerText: a.text,
          owner: a.owner || t.owner || "Group member",
          source: a.source || "Recorded check",
          date: a.date,
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null);

    const first = citations[0];
    return {
      language,
      groundingStatus: "RECORDED",
      answerSummary:
        language === "bn-IN"
          ? `${first.owner} (${first.date}) জানিয়েছেন: ${first.answerText}`
          : language === "hi-IN" || language === "hinglish"
            ? `${first.owner} ne ${first.date} ko check kiya: ${first.answerText}`
            : `${first.owner} checked on ${first.date}: ${first.answerText}`,
      citations,
      suggestedChecklistTask: null,
      suggestedChangePreview: null,
      modelSource: "deterministic-fallback",
    };
  }

  const needsRecheck = candidates.find((t) => evaluateTaskStatus(trip, t) === "Check again");
  if (needsRecheck) {
    return {
      language,
      groundingStatus: "NEEDS_RECHECK",
      answerSummary:
        language === "bn-IN"
          ? `প্ল্যান বদলে যাওয়ায় "${needsRecheck.question}" আবার যাচাই করতে হবে।`
          : language === "hi-IN" || language === "hinglish"
            ? `Plan badalne ke baad "${needsRecheck.question}" dobara confirm karna baaki hai.`
            : `Plan details changed, so "${needsRecheck.question}" needs to be checked again.`,
      citations: [],
      suggestedChecklistTask: {
        question: needsRecheck.question,
        item: needsRecheck.item,
      },
      suggestedChangePreview: null,
      modelSource: "deterministic-fallback",
    };
  }

  // Grounded plan-level synthesis for overarching trip dimensions when no
  // answered or needs-recheck checklist task already answered the question.
  {
    // 0. General Stay overview (excludes specific unconfirmed amenity questions like "Does the hotel have X?")
    if (
      /^(?:tell me about the stay\b|check details about\b|where are (?:you|they|we) staying|which (?:hotel|stay|homestay)|what is the stay|has (?:the group|a) (?:shortlisted )?a? ?stay|kahan ruk|kaunse hotel|কোথায় থাক|কোন হোটেলে)/i.test(
        q.trim()
      )
    ) {
      const stayName = plan.stay.trim();
      if (stayName) {
        const stayTasks = trip.tasks.filter(
          (t) => t.visible !== false && t.item === "Stay" && evaluateTaskStatus(trip, t) === "Answered" && t.answers.at(-1)?.text.trim()
        );
        const citations = stayTasks.slice(0, 2).map((t) => {
          const a = t.answers.at(-1)!;
          return {
            taskId: t.id,
            question: t.question,
            answerText: a.text,
            owner: a.owner || t.owner || "Group member",
            source: a.source || "Recorded check",
            date: a.date,
          };
        });
        const meta = [
          plan.nights > 0 ? `${plan.nights} ${plan.nights === 1 ? "night" : "nights"}` : "",
          plan.rooms > 0 ? `${plan.rooms} ${plan.rooms === 1 ? "room" : "rooms"}` : "",
          plan.backupStay?.trim() ? `Backup stay: ${plan.backupStay.trim()}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        return {
          language,
          groundingStatus: "RECORDED",
          answerSummary:
            language === "bn-IN"
              ? `থাকার জায়গা: ${stayName}${meta ? ` (${meta})` : ""}।`
              : language === "hi-IN" || language === "hinglish"
                ? `Planned stay: ${stayName}${meta ? ` (${meta})` : ""}.`
                : `Planned stay is ${stayName}${meta ? ` (${meta})` : ""}.`,
          citations,
          suggestedChecklistTask: null,
          suggestedChangePreview: null,
          modelSource: "deterministic-fallback",
        };
      }
    }

    // 1. Budget & per-person cost breakdown
    if (
      /\b(budget|per-person|per person|costs?|expenses?|quotes?|missing quotes?|over target|kharcha|kharch)\b|खर्च|बजट|খরচ|বাজেট/i.test(
        q
      )
    ) {
      const cost = calculateCost(trip);
      const share = cost.shares[0];
      if (share || plan.prices.length > 0) {
        const shareLabel = share ? formatMoney(share) : "unquoted";
        const targetNote =
          trip.budget > 0
            ? share && share > trip.budget
              ? ` (above ${formatMoney(trip.budget)} target)`
              : ` (target ${formatMoney(trip.budget)})`
            : "";
        const missingNote =
          cost.missing.length > 0 ? ` Pending quotes: ${cost.missing.join(", ")}.` : " All listed items have quotes.";
        return {
          language,
          groundingStatus: cost.missing.length === 0 && Boolean(share) ? "RECORDED" : "UNCONFIRMED",
          answerSummary:
            language === "bn-IN"
              ? `বর্তমান মাথাপিছু হিসাব ${shareLabel}${targetNote}।${cost.missing.length > 0 ? ` বাকি কোটেশন: ${cost.missing.join(", ")}।` : ""}`
              : language === "hi-IN" || language === "hinglish"
                ? `Abhi per-person estimate ${shareLabel} hai${targetNote}.${cost.missing.length > 0 ? ` Pending quotes: ${cost.missing.join(", ")}.` : " Sabhi quotes recorded hain."}`
                : `Current per-person estimate is ${shareLabel}${targetNote}.${missingNote}`,
          citations: [],
          suggestedChecklistTask:
            cost.missing.length > 0
              ? { question: `Confirm pending quotes: ${cost.missing.slice(0, 2).join(", ")}`, item: "Budget" }
              : null,
          suggestedChangePreview: null,
          modelSource: "deterministic-fallback",
        };
      }
    }

    // 2. Who is going / group members
    if (
      /\b(who is going|who's going|who’s going|who all|who is traveling|travelers|group members|companions|friends going|kaun kaun)\b|कौन कौन|कितने लोग|কারা যাচ্ছে/i.test(
        q
      )
    ) {
      const members = goingMembers(trip);
      const list = members.length > 0 ? members : trip.members;
      if (list.length > 0) {
        const names = list.map((m) => m.name).join(", ");
        return {
          language,
          groundingStatus: "RECORDED",
          answerSummary:
            language === "bn-IN"
              ? `এই ট্রিপে ${list.length} জন যাচ্ছেন: ${names}।`
              : language === "hi-IN" || language === "hinglish"
                ? `Is trip par ${list.length} log jaa rahe hain: ${names}.`
                : `${list.length} ${list.length === 1 ? "traveler is" : "travelers are"} listed on this plan: ${names}.`,
          citations: [],
          suggestedChecklistTask: null,
          suggestedChangePreview: null,
          modelSource: "deterministic-fallback",
        };
      }
    }

    // 3. Prepared Plan B / backup options
    if (
      /\b(backup plan|plan b|backup stay|backup route|if plans? change|if things change|weather changes|schedule changes|road closes?)\b|प्लान बी|रास्ता बंद|বিকল্প/i.test(
        q
      )
    ) {
      const parts = [
        plan.backup.trim() ? `Indoor/activity backup: ${plan.backup.trim()}` : "",
        plan.backupStay?.trim() ? `Backup stay: ${plan.backupStay.trim()}` : "",
        plan.backupRoute?.trim() ? `Alternate route: ${plan.backupRoute.trim()}` : "",
      ].filter(Boolean);
      if (parts.length > 0) {
        const joined = parts.join(" · ");
        return {
          language,
          groundingStatus: "RECORDED",
          answerSummary:
            language === "bn-IN"
              ? `পরিকল্পনায় নথিভুক্ত প্ল্যান B: ${joined}। যাত্রার আগে স্থানীয় নির্দেশিকা দেখে নিন।`
              : language === "hi-IN" || language === "hinglish"
                ? `Plan mein yeh Plan B options recorded hain: ${joined}. Nikalne se pehle local advisory zaroor check karein.`
                : `Recorded Plan B options: ${joined}. Please check local advisories before travel.`,
          citations: [],
          suggestedChecklistTask: null,
          suggestedChangePreview: null,
          modelSource: "deterministic-fallback",
        };
      }
    }

    // 4. Return transport & timing buffer
    if (
      /\b(return transport|departure timing|return timing|return service|buffer time|return departure)\b|वापसी कब|कब लौटेंगे|ফেরার সময়|ফেরার বাস/i.test(
        q
      )
    ) {
      const ret = [plan.bus.trim(), plan.departure.trim()].filter(Boolean).join(" at ");
      if (ret) {
        if (timing.shortBy && timing.shortBy > 0) {
          return {
            language,
            groundingStatus: "TIMING_CONFLICT",
            answerSummary:
              language === "bn-IN"
                ? `ফেরার পরিষেবা (${ret})-এর আগে বাফার ${timing.shortBy} মিনিট কম পড়ছে (${timing.latestEnd}-এর মধ্যে আউটিং শেষ করা প্রয়োজন)।`
                : language === "hi-IN" || language === "hinglish"
                  ? `Return (${ret}) se pehle buffer ${timing.shortBy} min tight hai (outing ${timing.latestEnd} tak khatam karni hogi).`
                  : `Return is scheduled via ${ret}, but the last outing runs ${timing.shortBy} min past the buffer (finish by ${timing.latestEnd}).`,
            citations: [],
            suggestedChecklistTask: {
              question: `Adjust outing end time to ${timing.latestEnd} or pick a later return`,
              item: "Return",
            },
            suggestedChangePreview: null,
            modelSource: "deterministic-fallback",
          };
        }
        return {
          language,
          groundingStatus: "RECORDED",
          answerSummary:
            language === "bn-IN"
              ? `নথিভুক্ত ফেরার ব্যবস্থা: ${ret}${plan.backupRoute?.trim() ? ` (বিকল্প রুট: ${plan.backupRoute.trim()})` : ""}।`
              : language === "hi-IN" || language === "hinglish"
                ? `Recorded return plan: ${ret}${plan.backupRoute?.trim() ? ` (Backup route: ${plan.backupRoute.trim()})` : ""}.`
                : `Recorded return transport: ${ret}${timing.latestEnd ? ` (buffer fits if outing ends by ${timing.latestEnd})` : ""}${plan.backupRoute?.trim() ? ` · Backup route: ${plan.backupRoute.trim()}` : ""}.`,
          citations: [],
          suggestedChecklistTask: null,
          suggestedChangePreview: null,
          modelSource: "deterministic-fallback",
        };
      }
    }

    // 5. Checklist summary / open / recheck items
    if (
      /\b(summarize the answered checks|checklist items|open checks|unanswered|checked again|pending checks)\b|चेकलिस्ट|চেকলিস্ট/i.test(
        q
      )
    ) {
      const visibleTasks = trip.tasks.filter((t) => t.visible !== false);
      const ansTasks = visibleTasks.filter((t) => evaluateTaskStatus(trip, t) === "Answered" && t.answers.at(-1)?.text.trim());
      const recheckTasks = visibleTasks.filter((t) => evaluateTaskStatus(trip, t) === "Check again");
      const openTasks = visibleTasks.filter((t) => evaluateTaskStatus(trip, t) !== "Answered");
      if (visibleTasks.length > 0) {
        if (recheckTasks.length > 0) {
          return {
            language,
            groundingStatus: "NEEDS_RECHECK",
            answerSummary: `${ansTasks.length} of ${visibleTasks.length} checks answered. Needs reconfirmation after edits: ${recheckTasks.map((t) => t.question).join("; ")}.`,
            citations: [],
            suggestedChecklistTask: { question: recheckTasks[0].question, item: recheckTasks[0].item },
            suggestedChangePreview: null,
            modelSource: "deterministic-fallback",
          };
        }
        const citations = ansTasks
          .slice(0, 3)
          .map((t) => {
            const a = t.answers.at(-1)!;
            return {
              taskId: t.id,
              question: t.question,
              answerText: a.text,
              owner: a.owner || t.owner || "Group member",
              source: a.source || "Recorded check",
              date: a.date,
            };
          });
        return {
          language,
          groundingStatus: openTasks.length === 0 ? "RECORDED" : "UNCONFIRMED",
          answerSummary:
            openTasks.length === 0
              ? `All ${visibleTasks.length} shared checklist questions have recorded answers.`
              : `${ansTasks.length} of ${visibleTasks.length} checks answered. Still open: ${openTasks.slice(0, 2).map((t) => t.question).join("; ")}.`,
          citations,
          suggestedChecklistTask: openTasks[0] ? { question: openTasks[0].question, item: openTasks[0].item } : null,
          suggestedChangePreview: null,
          modelSource: "deterministic-fallback",
        };
      }
    }

    // 7. Itinerary & dates overview
    if (
      /\b(itinerary|day-by-day|day by day|daily plan|travel dates|which dates|when is the trip)\b|कब जा रहे|शेड्यूल|কবে যাচ্ছ|সূচি/i.test(
        q
      )
    ) {
      const stops = plan.itinerary.slice(0, 4).map((s) => `Day ${s.day}: ${s.title}`).join(" · ");
      const route = [trip.origin, trip.destination].filter(Boolean).join(" → ");
      if (route || trip.dates || stops) {
        return {
          language,
          groundingStatus: "RECORDED",
          answerSummary: [
            route ? `${route}` : trip.title,
            trip.dates ? `(${trip.dates})` : "",
            stops ? `— ${stops}` : "",
          ]
            .filter(Boolean)
            .join(" "),
          citations: [],
          suggestedChecklistTask: null,
          suggestedChangePreview: null,
          modelSource: "deterministic-fallback",
        };
      }
    }
  }

  return {
    language,
    groundingStatus: "UNCONFIRMED",
    answerSummary:
      language === "bn-IN"
        ? "দল এখনো এটি নিশ্চিত করেনি। আপনি চাইলে এটি চেকলিস্টে যোগ করে তাদের জিজ্ঞেস করতে পারেন।"
        : language === "hi-IN" || language === "hinglish"
          ? "Group ne abhi yeh confirm nahi kiya hai. Kya aap isse checklist mein add karke poochna chahengi?"
          : "The group has not confirmed this yet. Would you like to add it as a checklist question for them?",
    citations: [],
    suggestedChecklistTask: {
      question: question.trim().length >= 8 ? question.trim() : matchedGroup?.fallbackQuestion ?? question.trim(),
      item: matchedGroup?.item ?? "Plan",
    },
    suggestedChangePreview: null,
    modelSource: "deterministic-fallback",
  };
}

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
