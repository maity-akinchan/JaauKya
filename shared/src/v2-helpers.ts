import { INDIA_REGIONS } from "./seeds/regions.js";
import { SEEDED_SPOTS } from "./seeds/spots.js";
import { SEEDED_COMMUNITY_THREADS } from "./seeds/community.js";
import { SEEDED_UPCOMING_EVENTS } from "./seeds/events.js";
import { createTripFromRegionTemplate, PREDEFINED_TRIP_TEMPLATES } from "./seeds/trip-templates.js";
import {
  CommunityThread,
  IndiaRegion,
  ModerationDecision,
  PredefinedTripPlan,
  Spot,
  SpotCategory,
  UpcomingEvent,
} from "./v2-schemas.js";

const REGION_BY_CODE = new Map<string, IndiaRegion>(
  INDIA_REGIONS.map((r) => [r.code.toUpperCase(), r])
);

const REGION_BY_SLUG = new Map<string, IndiaRegion>(
  INDIA_REGIONS.map((r) => [r.slug.toLowerCase(), r])
);

export function getRegionByCode(code: string): IndiaRegion | undefined {
  return REGION_BY_CODE.get(code.trim().toUpperCase());
}

export function getRegionBySlug(slug: string): IndiaRegion | undefined {
  return REGION_BY_SLUG.get(slug.trim().toLowerCase());
}

export function isValidRegionCode(code: string): boolean {
  return REGION_BY_CODE.has(code.trim().toUpperCase());
}

export function listStates(): IndiaRegion[] {
  return INDIA_REGIONS.filter((r) => r.type === "state");
}

export function listUnionTerritories(): IndiaRegion[] {
  return INDIA_REGIONS.filter((r) => r.type === "ut");
}

export interface LocalSeedSearchInput {
  query: string;
  regionCode?: string;
  category?: SpotCategory;
}

export interface LocalSeedSearchResult {
  spots: Spot[];
  communityMentions: CommunityThread[];
  events: UpcomingEvent[];
}

function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function scoreText(haystack: string, tokens: string[], weight: number): number {
  const lower = haystack.toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (lower.includes(token)) {
      score += weight;
    }
  }
  return score;
}

export function searchSeedsLocally(input: LocalSeedSearchInput): LocalSeedSearchResult {
  const normalizedRegion = input.regionCode?.trim().toUpperCase();
  const tokens = tokenizeQuery(input.query);
  const queryLower = input.query.trim().toLowerCase();

  const spots = SEEDED_SPOTS.filter((spot) => {
    if (normalizedRegion && spot.regionCode !== normalizedRegion) return false;
    if (input.category && spot.category !== input.category) return false;
    return true;
  })
    .map((spot) => {
      const region = getRegionByCode(spot.regionCode);
      if (tokens.length === 0) {
        return { spot, score: 1 };
      }
      let score = 0;
      score += scoreText(spot.name, tokens, 5);
      score += scoreText(spot.city, tokens, 4);
      score += scoreText(spot.category, tokens, 4);
      score += scoreText(spot.tags.join(" "), tokens, 3);
      score += scoreText(spot.summary, tokens, 2);
      if (region) {
        score += scoreText(`${region.name} ${region.capital}`, tokens, 3);
      }
      if (queryLower && spot.name.toLowerCase().includes(queryLower)) {
        score += 6;
      }
      return { spot, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.spot.highlightCount - a.spot.highlightCount)
    .map((entry) => entry.spot);

  const communityMentions = SEEDED_COMMUNITY_THREADS.filter((thread) =>
    normalizedRegion ? thread.regionCode === normalizedRegion : true
  )
    .map((thread) => {
      const region = getRegionByCode(thread.regionCode);
      if (tokens.length === 0) {
        return { thread, score: 1 };
      }
      let score = 0;
      score += scoreText(thread.title, tokens, 5);
      score += scoreText(thread.tags.join(" "), tokens, 3);
      score += scoreText(thread.body, tokens, 2);
      if (thread.spotName) score += scoreText(thread.spotName, tokens, 4);
      if (region) score += scoreText(`${region.name} ${region.capital}`, tokens, 3);
      return { thread, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.thread.likeCount - a.thread.likeCount)
    .map((entry) => entry.thread);

  const events = SEEDED_UPCOMING_EVENTS.filter((event) =>
    normalizedRegion ? event.regionCode === normalizedRegion : true
  )
    .map((event) => {
      const region = getRegionByCode(event.regionCode);
      if (tokens.length === 0) {
        return { event, score: 1 };
      }
      let score = 0;
      score += scoreText(event.title, tokens, 5);
      score += scoreText(event.venue, tokens, 4);
      score += scoreText(event.category, tokens, 3);
      score += scoreText(event.summary, tokens, 2);
      if (region) score += scoreText(`${region.name} ${region.capital}`, tokens, 3);
      return { event, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.event);

  return { spots, communityMentions, events };
}

const PII_PATTERNS: RegExp[] = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /(?:^|[\s(,:])(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/,
  /(?:^|[\s(,:])(?:\+91[\s-]?)?[6-9]\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/,
  /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/,
  /\b[A-Z]{5}\d{4}[A-Z]\b/,
  /\b(home address is|phone number is|whatsapp me at|call me at)\b/i,
];

const TOXIC_PATTERNS: RegExp[] = [
  /\b(kill yourself|kys|terrorist\w*|rape|raped|raping|rapist\w*|molest\w*|porn\w*|xxx|escort\w*|fuck\w*|motherfuck\w*|bitch\w*|bastard\w*|asshole\w*|cunt\w*|dickhead\w*|shithead\w*|stalker\w*)\b/i,
  /\b(madarchod\w*|behenchod\w*|bhenchod\w*|bhos[dr]i\w*|chutiy\w*|haram(?:i\w*|khor\w*|zada\w*)|kamin[ae]\w*|randi\w*|gandu\w*)\b/i,
  /(?:मादरचोद|बहनचोद|भोस[ड़ड]़?[ीि]?क?[ेै]?|चूतिया|हरामी|रंडी|गांडू|लौड़ा|कमीने|कमीना)/,
  /\b(hate all|attack them|beat them up)\b/i,
];

const SPAM_PATTERNS: RegExp[] = [
  /\b(buy followers|crypto giveaway|click here to win|guaranteed profit|telegram channel|whatsapp group link|bit\.ly|tinyurl\.com|loan approval)\b/i,
];

const UNRELIABLE_COMMITMENT_PATTERNS: RegExp[] = [
  /\b(?:weather|rainy?|snowy?|sunny|monsoon|storm|temp(?:erature)?)\s+(?:forecast|prediction)s?\b/i,
  /\b(?:will definitely rain|won't rain|no rain guaranteed|zero chance of rain|guaranteed sunshine|temperature\s+(?:is|will\s+be|around|drops?\s+to))\b/i,
  /\d+\s*(?:°\s*[cf]|degrees?\s*(?:celsius|fahrenheit|c|f))\b/i,
  /\b(?:100%\s*safe|guaranteed\s+safe(?:ty)?|safe(?:ty)?\s+(?:is\s+)?guaranteed|safe\s+(?:road|route|drive|highway|trip|travel)\s+guaranteed|completely\s+safe\s+(?:road|route|drive|to\s+travel)|zero\s+(?:accident|risk)s?|safety\s+score\s*:?\s*\d+|officially\s+certified\s+safe)\b/i,
];

export function moderateTextLocally(text: string): ModerationDecision {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      status: "REJECTED",
      reasonCode: "EMPTY_CONTENT",
      consumerMessage: "Please enter a message before posting.",
      provider: "deterministic-guard",
    };
  }

  if (PII_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      status: "REJECTED",
      reasonCode: "PII_DETECTED",
      consumerMessage:
        "For privacy, please remove phone numbers, email addresses, or personal ID numbers before sharing.",
      provider: "deterministic-guard",
    };
  }

  if (TOXIC_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      status: "REJECTED",
      reasonCode: "TOXIC_CONTENT",
      consumerMessage:
        "This post couldn't be shared because it goes against our community guidelines. Please keep discussions respectful.",
      provider: "deterministic-guard",
    };
  }

  const urlCount = (trimmed.match(/https?:\/\//gi) ?? []).length;
  if (urlCount >= 2 || SPAM_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      status: "REJECTED",
      reasonCode: "SPAM_DETECTED",
      consumerMessage: "Promotional links or spam aren't allowed in regional community posts.",
      provider: "deterministic-guard",
    };
  }

  if (UNRELIABLE_COMMITMENT_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      status: "REJECTED",
      reasonCode: "UNRELIABLE_COMMITMENT",
      consumerMessage:
        "Please avoid weather forecasts, temperatures, or safety guarantees. Share seasonal tips and personal observations instead.",
      provider: "deterministic-guard",
    };
  }

  return {
    status: "APPROVED",
    provider: "deterministic-guard",
  };
}

export interface ExportedSeedsBundle {
  version: string;
  regions: IndiaRegion[];
  tripTemplates: PredefinedTripPlan[];
  spots: Spot[];
  communityThreads: CommunityThread[];
  events: UpcomingEvent[];
}

export function buildExportedSeedsBundle(): ExportedSeedsBundle {
  return {
    version: "2.0.0",
    regions: [...INDIA_REGIONS],
    tripTemplates: [
      ...PREDEFINED_TRIP_TEMPLATES.map((t) => structuredClone(t)),
      ...INDIA_REGIONS.filter(region => !PREDEFINED_TRIP_TEMPLATES.some(t => t.regionCode === region.code))
        .map(region => {
          const trip = createTripFromRegionTemplate(region.code);
          return { templateId: trip.templateId!, regionCode: region.code, tagline: region.tagline, trip };
        }),
    ],
    spots: SEEDED_SPOTS.map((s) => structuredClone(s)),
    communityThreads: SEEDED_COMMUNITY_THREADS.map((c) => structuredClone(c)),
    events: SEEDED_UPCOMING_EVENTS.map((e) => structuredClone(e)),
  };
}
