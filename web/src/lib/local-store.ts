import {
  ALLOWED_IMAGE_MIMES,
  createTripFromRegionTemplate,
  MAX_IMAGE_UPLOAD_BYTES,
  moderateTextLocally,
  PREFERRED_LANGUAGES,
  SEEDED_COMMUNITY_THREADS,
  SEEDED_SPOTS,
  type CircleConnection,
  type CircleRelation,
  type CommunityComment,
  type CommunityPostType,
  type CommunityThread,
  type PreferredLanguage,
  type Spot,
  type SpotCategory,
  type Trip,
  type UserProfile,
  type UserRole,
} from "@jaaukya/shared";
import { CONSUMER_MESSAGES } from "./errors";

const KEYS = {
  profile: "jaaukya_profile_v2",
  circle: "jaaukya_circle_v2",
  trips: "jaaukya_trips_v2",
  spots: "jaaukya_custom_spots_v2",
  spotStats: "jaaukya_spot_stats_v2",
  threads: "jaaukya_custom_threads_v2",
  comments: "jaaukya_custom_comments_v2",
} as const;

export interface LocalStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): LocalStorageAdapter | null {
  if (typeof window === "undefined") return null;
  return window.localStorage;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson<T>(
  key: string,
  fallback: T,
  guard?: (val: unknown) => val is T,
  storage = defaultStorage()
): T {
  if (!storage) return fallback;
  const raw = storage.getItem(key);
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || parsed === undefined) return fallback;
    if (guard && !guard(parsed)) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

function readArray<T>(key: string, storage = defaultStorage()): T[] {
  return readJson<T[]>(key, [], Array.isArray, storage);
}

function readObjectMap<T>(key: string, storage = defaultStorage()): Record<string, T> {
  return readJson<Record<string, T>>(
    key,
    {},
    (val): val is Record<string, T> => isPlainObject(val),
    storage
  );
}

function writeJson<T>(key: string, value: T, storage = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly
  }
}

export function createDefaultProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    userSub: overrides.userSub ?? "guest-local",
    displayName: overrides.displayName ?? "Traveler",
    email: overrides.email ?? "",
    role: overrides.role ?? "traveler",
    homeCity: overrides.homeCity ?? "",
    homeRegionCode: overrides.homeRegionCode,
    preferredLanguage: overrides.preferredLanguage ?? "en-IN",
    onboardingCompleted: overrides.onboardingCompleted ?? false,
    avatarUrl: overrides.avatarUrl,
    updatedAt: new Date().toISOString(),
  };
}

export function loadLocalProfile(storage = defaultStorage()): UserProfile {
  const defaults = createDefaultProfile();
  const raw = readJson<Record<string, unknown>>(KEYS.profile, {}, isPlainObject, storage);
  const role: UserRole = raw.role === "parent" ? "parent" : "traveler";
  const preferredLanguage: PreferredLanguage =
    typeof raw.preferredLanguage === "string" &&
    (PREFERRED_LANGUAGES as readonly string[]).includes(raw.preferredLanguage)
      ? (raw.preferredLanguage as PreferredLanguage)
      : defaults.preferredLanguage;

  return {
    userSub: typeof raw.userSub === "string" && raw.userSub.trim() ? raw.userSub : defaults.userSub,
    displayName:
      typeof raw.displayName === "string" && raw.displayName.trim()
        ? raw.displayName
        : defaults.displayName,
    email: typeof raw.email === "string" ? raw.email : defaults.email,
    role,
    homeCity: typeof raw.homeCity === "string" ? raw.homeCity : defaults.homeCity,
    homeRegionCode:
      typeof raw.homeRegionCode === "string" && raw.homeRegionCode.trim()
        ? raw.homeRegionCode
        : defaults.homeRegionCode,
    preferredLanguage,
    onboardingCompleted:
      typeof raw.onboardingCompleted === "boolean"
        ? raw.onboardingCompleted
        : defaults.onboardingCompleted,
    avatarUrl: typeof raw.avatarUrl === "string" ? raw.avatarUrl : undefined,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : defaults.updatedAt,
  };
}

export function saveLocalProfile(
  patch: Partial<UserProfile>,
  storage = defaultStorage()
): UserProfile {
  const current = loadLocalProfile(storage);
  const next: UserProfile = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  writeJson(KEYS.profile, next, storage);
  return next;
}

export function loadLocalCircle(storage = defaultStorage()): CircleConnection[] {
  return readArray<CircleConnection>(KEYS.circle, storage).filter(
    (c) => isPlainObject(c) && typeof c.connectionId === "string" && typeof c.displayName === "string"
  );
}

export function saveLocalCircle(
  connections: CircleConnection[],
  storage = defaultStorage()
): CircleConnection[] {
  writeJson(KEYS.circle, connections, storage);
  return connections;
}

export function addLocalCircleContact(
  input: {
    displayName: string;
    email?: string;
    relation: CircleRelation;
    role: UserRole;
  },
  storage = defaultStorage()
): CircleConnection {
  const trimmedName = input.displayName.trim();
  if (!trimmedName || trimmedName.length > 80) {
    throw new Error("Please enter a valid contact name.");
  }

  const normalizedEmail = input.email?.trim() ? input.email.trim().toLowerCase() : undefined;
  const current = loadLocalCircle(storage);

  // Deduplicate by email (when provided) or case-insensitive displayName + relation
  const existing = current.find((c) => {
    if (normalizedEmail && c.email) {
      return c.email.toLowerCase() === normalizedEmail;
    }
    return (
      c.displayName.trim().toLowerCase() === trimmedName.toLowerCase() &&
      c.relation === input.relation
    );
  });
  if (existing) {
    return existing;
  }

  const profile = loadLocalProfile(storage);
  const conn: CircleConnection = {
    connectionId: `conn-local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ownerSub: profile.userSub,
    displayName: trimmedName,
    email: normalizedEmail,
    relation: input.relation,
    role: input.role,
    status: "active",
    createdAt: new Date().toISOString(),
  };
  const updated = [conn, ...current];
  saveLocalCircle(updated, storage);
  return conn;
}

export function removeLocalCircleContact(
  connectionId: string,
  storage = defaultStorage()
): CircleConnection[] {
  const updated = loadLocalCircle(storage).filter((c) => c.connectionId !== connectionId);
  return saveLocalCircle(updated, storage);
}

export function loadLocalTrips(storage = defaultStorage()): Trip[] {
  return readArray<Trip>(KEYS.trips, storage).filter(
    (t) => isPlainObject(t) && typeof t.id === "string" && Array.isArray(t.options)
  );
}

export function saveLocalTrips(trips: Trip[], storage = defaultStorage()): Trip[] {
  writeJson(KEYS.trips, trips, storage);
  return trips;
}

export function getLocalTripById(tripId: string, storage = defaultStorage()): Trip | null {
  const saved = loadLocalTrips(storage).find((t) => t.id === tripId);
  if (saved) return saved;
  return null;
}

export function createAndSaveTripFromTemplate(
  regionCode: string,
  opts: { origin?: string; dates?: string } = {},
  storage = defaultStorage()
): Trip {
  const template = createTripFromRegionTemplate(regionCode);
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const trip: Trip = {
    ...template,
    id: `trip-${regionCode.toLowerCase()}-${suffix}`,
    origin: opts.origin?.trim() || template.origin,
    dates: opts.dates?.trim() || template.dates,
  };
  const current = loadLocalTrips(storage);
  saveLocalTrips([trip, ...current], storage);
  return trip;
}

export function createCustomLocalTrip(
  input: {
    title: string;
    origin: string;
    destination: string;
    dates: string;
    regionCode?: string;
    nights?: number;
    stay?: string;
    reason?: string;
  },
  storage = defaultStorage()
): Trip {
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const nights = Math.max(1, input.nights ?? 2);
  const trip: Trip = {
    id: `trip-custom-${suffix}`,
    title: input.title.trim(),
    origin: input.origin.trim(),
    destination: input.destination.trim(),
    dates: input.dates.trim(),
    budget: 600000,
    reason: input.reason?.trim() || `Planned trip to ${input.destination.trim()}`,
    art: 0,
    regionCode: input.regionCode,
    isPredefined: false,
    members: [{ name: loadLocalProfile(storage).displayName || "You", going: true, consent: true }],
    options: [
      {
        name: "Primary Plan",
        stay: input.stay?.trim() || `${input.destination.trim()} Stay`,
        rooms: 1,
        nights,
        bus: "Return travel TBD",
        departure: "18:00",
        outing: `${input.destination.trim()} exploration`,
        backup: "Local cafe & indoor museum",
        itinerary: [
          { day: 1, time: "11:00", title: `Arrive in ${input.destination.trim()}` },
          { day: 1, time: "16:30", title: "Local neighborhood walk" },
          { day: nights + 1, time: "16:00", title: `Return to ${input.origin.trim()}` },
        ],
        prices: [
          {
            label: "Stay estimate",
            amount: 220000,
            unit: "Per room/night",
            date: "",
            link: "",
            item: "Stay",
            party: 2,
            scope: [],
          },
          {
            label: "Return travel",
            amount: 140000,
            unit: "Per person",
            date: "",
            link: "",
            item: "Return",
            party: 0,
            scope: [],
          },
        ],
        end: "15:30",
        transfer: 45,
        buffer: 30,
      },
    ],
    selected: 0,
    tasks: [
      {
        id: `task-stay-${suffix}`,
        question: `Confirm check-in details for ${input.destination.trim()} stay`,
        item: "Stay",
        owner: "You",
        due: "",
        required: true,
        visible: true,
        answers: [],
      },
      {
        id: `task-return-${suffix}`,
        question: "Confirm return timing and pickup point",
        item: "Return",
        owner: "You",
        due: "",
        required: true,
        visible: true,
        answers: [],
      },
    ],
    versions: [],
    checkIns: [],
    revision: 1,
  };
  const current = loadLocalTrips(storage);
  saveLocalTrips([trip, ...current], storage);
  return trip;
}

interface LocalSpotStats {
  ratingSum: number;
  ratingCount: number;
  userRating?: number;
  highlightCount: number;
  highlightedByUser: boolean;
}

function loadSpotStatsMap(storage = defaultStorage()): Record<string, LocalSpotStats> {
  return readObjectMap<LocalSpotStats>(KEYS.spotStats, storage);
}

export function listLocalRegionSpots(
  regionCode: string,
  category?: SpotCategory,
  storage = defaultStorage()
): Spot[] {
  const normalized = regionCode.toUpperCase();
  const custom = readArray<Spot>(KEYS.spots, storage).filter(
    (s) => isPlainObject(s) && typeof s.id === "string" && s.regionCode === normalized
  );
  const seeded = SEEDED_SPOTS.filter((s) => s.regionCode === normalized);
  const statsMap = loadSpotStatsMap(storage);

  const merged = [...custom, ...seeded].filter((s) => !category || s.category === category);
  return merged.map((spot) => {
    const stat = statsMap[spot.id];
    if (!stat || !isPlainObject(stat)) return spot;
    const ratingSum = typeof stat.ratingSum === "number" ? stat.ratingSum : spot.ratingSum;
    const ratingCount = typeof stat.ratingCount === "number" ? stat.ratingCount : spot.ratingCount;
    const avg = ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 10) / 10 : 0;
    return {
      ...spot,
      ratingSum,
      ratingCount,
      averageRating: avg,
      highlightCount:
        typeof stat.highlightCount === "number" ? stat.highlightCount : spot.highlightCount,
      highlightedByUser: Boolean(stat.highlightedByUser),
    };
  });
}

export function createLocalSpot(
  input: {
    regionCode: string;
    name: string;
    category: SpotCategory;
    city: string;
    address?: string;
    summary: string;
    tags?: string[];
    photoUrls?: string[];
  },
  storage = defaultStorage()
): Spot {
  const check = moderateTextLocally(
    [input.name, input.city, input.address ?? "", input.summary].join("\n")
  );
  if (check.status === "REJECTED") {
    throw new Error(check.consumerMessage ?? CONSUMER_MESSAGES.moderationDefault);
  }
  const profile = loadLocalProfile(storage);
  const spot: Spot = {
    id: `spot-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    regionCode: input.regionCode.toUpperCase(),
    name: input.name.trim(),
    category: input.category,
    city: input.city.trim(),
    address: input.address?.trim() ?? "",
    summary: input.summary.trim(),
    source: "community",
    averageRating: 0,
    ratingCount: 0,
    ratingSum: 0,
    highlightCount: 0,
    highlightedByUser: false,
    tags: input.tags ?? [],
    mediaIds: [],
    photoUrls: input.photoUrls ?? [],
    authorSub: profile.userSub,
    authorName: profile.displayName || "Traveler",
    isCuratedStarter: false,
    createdAt: new Date().toISOString(),
  };
  const current = readArray<Spot>(KEYS.spots, storage);
  writeJson(KEYS.spots, [spot, ...current], storage);
  return spot;
}

export function rateLocalSpot(
  spot: Spot,
  rating: number,
  storage = defaultStorage()
): Spot {
  const safeRating = Math.max(1, Math.min(5, Math.round(rating)));
  const statsMap = loadSpotStatsMap(storage);
  const prev = isPlainObject(statsMap[spot.id])
    ? statsMap[spot.id]
    : {
        ratingSum: spot.ratingSum || Math.round(spot.averageRating * spot.ratingCount),
        ratingCount: spot.ratingCount,
        highlightCount: spot.highlightCount,
        highlightedByUser: Boolean(spot.highlightedByUser),
      };

  const nextSum =
    prev.userRating !== undefined
      ? prev.ratingSum - prev.userRating + safeRating
      : prev.ratingSum + safeRating;
  const nextCount = prev.userRating !== undefined ? prev.ratingCount : prev.ratingCount + 1;

  statsMap[spot.id] = {
    ...prev,
    ratingSum: nextSum,
    ratingCount: nextCount,
    userRating: safeRating,
  };
  writeJson(KEYS.spotStats, statsMap, storage);
  return {
    ...spot,
    ratingSum: nextSum,
    ratingCount: nextCount,
    averageRating: Math.round((nextSum / nextCount) * 10) / 10,
  };
}

export function toggleLocalSpotHighlight(
  spot: Spot,
  storage = defaultStorage()
): { spot: Spot; highlighted: boolean } {
  const statsMap = loadSpotStatsMap(storage);
  const prev = isPlainObject(statsMap[spot.id])
    ? statsMap[spot.id]
    : {
        ratingSum: spot.ratingSum || Math.round(spot.averageRating * spot.ratingCount),
        ratingCount: spot.ratingCount,
        highlightCount: spot.highlightCount,
        highlightedByUser: Boolean(spot.highlightedByUser),
      };
  const nextHighlighted = !prev.highlightedByUser;
  const nextHighlightCount = Math.max(0, prev.highlightCount + (nextHighlighted ? 1 : -1));
  statsMap[spot.id] = {
    ...prev,
    highlightedByUser: nextHighlighted,
    highlightCount: nextHighlightCount,
  };
  writeJson(KEYS.spotStats, statsMap, storage);
  return {
    highlighted: nextHighlighted,
    spot: {
      ...spot,
      highlightCount: nextHighlightCount,
      highlightedByUser: nextHighlighted,
    },
  };
}

export function listLocalRegionThreads(
  regionCode: string,
  storage = defaultStorage()
): CommunityThread[] {
  const normalized = regionCode.toUpperCase();
  const custom = readArray<CommunityThread>(KEYS.threads, storage).filter(
    (t) => isPlainObject(t) && typeof t.id === "string" && t.regionCode === normalized
  );
  const seeded = SEEDED_COMMUNITY_THREADS.filter((t) => t.regionCode === normalized);
  const commentsByThread = readObjectMap<CommunityComment[]>(KEYS.comments, storage);
  return [...custom, ...seeded]
    .map((t) => {
      const extra = Array.isArray(commentsByThread[t.id]) ? commentsByThread[t.id].length : 0;
      return {
        ...t,
        commentCount: t.commentCount + extra,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createLocalThread(
  input: {
    regionCode: string;
    title: string;
    body: string;
    postType: CommunityPostType;
    spotName?: string;
    photoUrls?: string[];
    tags?: string[];
  },
  storage = defaultStorage()
): CommunityThread {
  const check = moderateTextLocally([input.title, input.body, input.spotName ?? ""].join("\n"));
  if (check.status === "REJECTED") {
    throw new Error(check.consumerMessage ?? CONSUMER_MESSAGES.moderationDefault);
  }
  const profile = loadLocalProfile(storage);
  const role: UserRole = profile.role ?? "traveler";
  const thread: CommunityThread = {
    id: `thread-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    regionCode: input.regionCode.toUpperCase(),
    title: input.title.trim(),
    body: input.body.trim(),
    postType: input.postType,
    authorSub: profile.userSub,
    authorName: profile.displayName || "Traveler",
    authorRole: role,
    authorType: role,
    isCuratedStarter: false,
    spotName: input.spotName?.trim() || undefined,
    mediaIds: [],
    photoUrls: input.photoUrls ?? [],
    tags: input.tags ?? [],
    likeCount: 0,
    commentCount: 0,
    createdAt: new Date().toISOString(),
  };
  const current = readArray<CommunityThread>(KEYS.threads, storage);
  writeJson(KEYS.threads, [thread, ...current], storage);
  return thread;
}

export function listLocalThreadComments(
  threadId: string,
  storage = defaultStorage()
): CommunityComment[] {
  const map = readObjectMap<CommunityComment[]>(KEYS.comments, storage);
  const list = map[threadId];
  return Array.isArray(list) ? list : [];
}

export function createLocalComment(
  threadId: string,
  regionCode: string,
  body: string,
  storage = defaultStorage()
): CommunityComment {
  const check = moderateTextLocally(body);
  if (check.status === "REJECTED") {
    throw new Error(check.consumerMessage ?? CONSUMER_MESSAGES.moderationDefault);
  }
  const profile = loadLocalProfile(storage);
  const role: UserRole = profile.role ?? "traveler";
  const comment: CommunityComment = {
    id: `cmt-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    threadId,
    regionCode: regionCode.toUpperCase(),
    body: body.trim(),
    authorSub: profile.userSub,
    authorName: profile.displayName || "Traveler",
    authorRole: role,
    authorType: role,
    isCuratedStarter: false,
    createdAt: new Date().toISOString(),
  };
  const map = readObjectMap<CommunityComment[]>(KEYS.comments, storage);
  const existing = Array.isArray(map[threadId]) ? map[threadId] : [];
  map[threadId] = [...existing, comment];
  writeJson(KEYS.comments, map, storage);
  return comment;
}

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
  contentType?: "image/jpeg" | "image/png" | "image/webp";
}

export function validateImageFile(file: { type: string; size: number }): ImageValidationResult {
  const normalizedType = file.type.toLowerCase();
  if (!(ALLOWED_IMAGE_MIMES as readonly string[]).includes(normalizedType)) {
    return { valid: false, error: CONSUMER_MESSAGES.invalidImageType };
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return { valid: false, error: CONSUMER_MESSAGES.imageTooLarge };
  }
  return {
    valid: true,
    contentType: normalizedType as "image/jpeg" | "image/png" | "image/webp",
  };
}

export const MAX_LOCAL_PREVIEW_DATA_URL_BYTES = 180_000;

/**
 * Validates a picked image file and produces a safe bounded local preview URL for guest mode.
 * If a FileReader data URL exceeds `MAX_LOCAL_PREVIEW_DATA_URL_BYTES`, falls back to `URL.createObjectURL`.
 */
export async function readImageFileAsPreview(file: File): Promise<string> {
  const validation = validateImageFile(file);
  if (!validation.valid) {
    throw new Error(validation.error ?? CONSUMER_MESSAGES.invalidImageType);
  }

  if (file.size <= MAX_LOCAL_PREVIEW_DATA_URL_BYTES && typeof FileReader !== "undefined") {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error(CONSUMER_MESSAGES.uploadFailed));
        }
      };
      reader.onerror = () => reject(new Error(CONSUMER_MESSAGES.uploadFailed));
      reader.readAsDataURL(file);
    });
  }

  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return URL.createObjectURL(file);
  }

  throw new Error(CONSUMER_MESSAGES.uploadFailed);
}

export type { PreferredLanguage };
