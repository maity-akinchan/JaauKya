export interface MatchableTrip {
  id: string;
  title: string;
  destination?: string;
  origin?: string;
  dates?: string;
  versionNumber?: number;
}

export type TripUtteranceResult<T extends MatchableTrip> =
  | { intent: "list_trips" }
  | { intent: "select_trip"; trip: T; question: string }
  | { intent: "ambiguous"; matches: T[] }
  | { intent: "none"; question: string };

const LIST_TRIPS_PATTERNS = [
  /\b(what|which|show|list|tell me|my)\b.*\btrips?\b/i,
  /\btrips?\b.*\b(do i have|available|list|planned|shared)\b/i,
  /#trip\b/i,
  /\b(mere|meri|mera|kaun ?se|kaun ?si|kaunse|kaunsi)\b.*\b(trips?|plan|yatra)\b/i,
  /আমার\s*(ট্রিপ|প্ল্যান|ভ্রমণ)/i,
  /मेरे\s*(ट्रिप|प्लान|यात्रा)/i,
  /कौन\s*से\s*ट्रिप/i,
];

const SELECT_ONLY_PATTERNS = [
  /^(?:please\s+)?(?:select|open|choose|pick|switch to|use|talk about|let'?s talk about|tag|select trip)\s+/i,
  /^(?:my\s+)?/i,
  /\s*(?:trip|plan|yatra|wali trip|vala trip|ka trip|ki trip|ke baare mein|ke bare mein|about|please|ko select karo|kholo|batao)\s*$/i,
];

const STOP_WORDS = new Set([
  "the", "my", "our", "trip", "plan", "to", "for", "in", "on", "at", "about", "of",
  "me", "tell", "check", "select", "open", "switch", "talk", "is", "are", "was",
  "does", "do", "have", "has", "what", "how", "when", "where", "with", "ka", "ki",
  "ke", "mein", "me", "hai", "hain", "mera", "meri", "mere", "karo", "batao", "kholo",
  "wali", "vala", "and", "or", "can", "will", "please", "saathi", "safar", "safarsaathi",
  "winter", "summer", "family", "group",
]);

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[#@.,?!:;'"()[\]{}]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function significantTokens(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function looksLikeSelectOnly(utterance: string, matchedTrip: MatchableTrip): boolean {
  let remainder = normalize(utterance);
  const candidates = [matchedTrip.title, matchedTrip.destination ?? "", matchedTrip.origin ?? ""]
    .map(normalize)
    .filter(Boolean);
  for (const c of candidates) {
    remainder = remainder.replace(c, " ");
  }
  for (const token of significantTokens(matchedTrip.title + " " + (matchedTrip.destination ?? ""))) {
    remainder = remainder.replace(new RegExp(`\\b${token}\\b`, "g"), " ");
  }
  for (const pat of SELECT_ONLY_PATTERNS) {
    remainder = remainder.replace(pat, " ");
  }
  const leftover = significantTokens(remainder);
  return leftover.length === 0;
}

/**
 * Matches a spoken or typed chat message against the caller's authorized trips
 * so SafarSaathi can list, switch, or answer about a specific trip hands-free.
 */
export function matchTripsFromUtterance<T extends MatchableTrip>(
  utterance: string,
  trips: T[],
  currentlySelectedId?: string | null
): TripUtteranceResult<T> {
  const cleaned = utterance.replace(/#trip\b/gi, "").trim();
  const norm = normalize(utterance);

  if (!norm) {
    return { intent: "list_trips" };
  }

  // Exact "#trip" always asks to pick a trip
  if (/^#trip$/i.test(utterance.trim())) {
    return { intent: "list_trips" };
  }

  // Score every authorized trip by exact title/destination/origin match + token overlap
  const utteranceTokens = new Set(significantTokens(utterance));
  const scored = trips
    .map((trip) => {
      const titleNorm = normalize(trip.title);
      const destNorm = normalize(trip.destination ?? "");
      const originNorm = normalize(trip.origin ?? "");
      let score = 0;

      if (titleNorm && norm.includes(titleNorm)) score += 10;
      if (destNorm && destNorm.length >= 3 && norm.includes(destNorm)) score += 7;
      if (originNorm && originNorm.length >= 3 && norm.includes(`from ${originNorm}`)) score += 4;

      const tripTokens = new Set([
        ...significantTokens(trip.title),
        ...significantTokens(trip.destination ?? ""),
      ]);
      for (const t of tripTokens) {
        if (utteranceTokens.has(t)) score += 3;
      }

      return { trip, score };
    })
    .filter((entry) => entry.score >= 3)
    .sort((a, b) => b.score - a.score);

  // Explicit list query wins if no single trip was specifically named
  const isListQuery = LIST_TRIPS_PATTERNS.some((re) => re.test(utterance));
  if (scored.length === 0) {
    if (isListQuery) return { intent: "list_trips" };
    return { intent: "none", question: cleaned || utterance.trim() };
  }

  const topScore = scored[0].score;
  const topMatches = scored.filter((s) => s.score === topScore).map((s) => s.trip);

  if (topMatches.length > 1) {
    // If one of the tied trips is already selected and user asked a question, keep it
    const activeMatch = currentlySelectedId
      ? topMatches.find((t) => t.id === currentlySelectedId)
      : undefined;
    if (activeMatch && !looksLikeSelectOnly(utterance, activeMatch)) {
      return { intent: "select_trip", trip: activeMatch, question: cleaned || utterance.trim() };
    }
    return { intent: "ambiguous", matches: topMatches.slice(0, 4) };
  }

  const best = topMatches[0];
  const question = looksLikeSelectOnly(utterance, best) ? "" : cleaned || utterance.trim();
  return { intent: "select_trip", trip: best, question };
}
