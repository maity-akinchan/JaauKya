import {
  chooseOption,
  computeDiff,
  createSampleManaliTrip,
  getRegionByCode,
  INDIA_REGIONS,
  matchConcernLocally,
  PREDEFINED_TRIP_TEMPLATES,
  projectFamilyVersion,
  searchSeedsLocally,
  SEEDED_UPCOMING_EVENTS,
  type CircleConnection,
  type CircleRelation,
  type CommunityComment,
  type CommunityPostType,
  type CommunityThread,
  type ConcernAnalysis,
  type Feedback,
  type IndiaRegion,
  type MediaScope,
  type PlaceSearchResponse,
  type PredefinedTripPlan,
  type PreferredLanguage,
  type PresignMediaResponse,
  type Spot,
  type SpotCategory,
  type Trip,
  type TripDiff,
  type UpcomingEventsResponse,
  type UserProfile,
  type UserRole,
  type Version,
  type VoiceLanguageCode,
} from "@jaaukya/shared";
import { isGuestSession, type AuthSession } from "./auth";
import { CONSUMER_MESSAGES, parseApiError } from "./errors";
import {
  addLocalCircleContact,
  createAndSaveTripFromTemplate,
  createCustomLocalTrip,
  createLocalComment,
  createLocalSpot,
  createLocalThread,
  getLocalTripById,
  listLocalRegionSpots,
  listLocalRegionThreads,
  listLocalThreadComments,
  loadLocalCircle,
  loadLocalProfile,
  loadLocalTrips,
  rateLocalSpot,
  readImageFileAsPreview,
  removeLocalCircleContact,
  saveLocalProfile,
  saveLocalTrips,
  toggleLocalSpotHighlight,
  validateImageFile,
} from "./local-store";

export interface InboxProposal {
  tripId: string;
  latestVersion: number;
  recipient: string;
  date: string;
  title: string;
  destination: string;
  origin: string;
  dates: string;
  art: number;
  openQuestions: number;
  travelerCount: number;
}

export interface ProposalDetailResponse {
  version: Version;
  previousVersionNumber: number | null;
  diffSincePrevious: TripDiff | null;
  updates: Array<{ id: string; authorName: string; kind: string; message: string; createdAt: string }>;
}

function getApiBase(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "";
}

function hasRemoteApi(session: AuthSession | null | undefined): boolean {
  return Boolean(getApiBase() && session && !isGuestSession(session));
}

async function safeResponseJson<T>(
  res: Response,
  fallbackError: string = CONSUMER_MESSAGES.fetchFailed
): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(fallbackError);
  }
}

async function apiFetch(
  session: AuthSession,
  path: string,
  init: RequestInit = {},
  fallbackError: string = CONSUMER_MESSAGES.fetchFailed
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${getApiBase()}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${session.idToken}`,
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new Error(fallbackError);
  }
  if (!res.ok) {
    throw await parseApiError(res, fallbackError);
  }
  return res;
}

function buildDemoProposal(): ProposalDetailResponse {
  const v1Base = createSampleManaliTrip();
  const { trip: withV1, version: v1 } = projectFamilyVersion(v1Base, {
    recipient: "Mum",
    note: "Our last winter break before placements — here is everything we checked so far.",
    promise: "We’ll message right after check-in and before boarding the return bus.",
    names: true,
    costs: true,
    date: "18 Dec 2026, 18:10",
  });
  const v2Trip = chooseOption(withV1, 1);
  const { version: v2 } = projectFamilyVersion(v2Trip, {
    recipient: "Mum",
    note: "We compared Stay B (₹400 less each) — room heating is marked to check again.",
    promise: "We’ll message right after check-in and before boarding the return bus.",
    names: true,
    costs: true,
    date: "19 Dec 2026, 11:30",
  });
  return {
    version: v2,
    previousVersionNumber: v1.number,
    diffSincePrevious: computeDiff(v1.trip, v2.trip),
    updates: [
      {
        id: "upd-demo-1",
        authorName: "Aanya",
        kind: "custom",
        message: "Shared proposal v2 with Stay B comparison. Calling hotel reception today.",
        createdAt: "2026-12-19T06:00:00Z",
      },
    ],
  };
}

// ============================================================================
// Family Proposal & Trip Endpoints
// ============================================================================

export async function fetchInbox(session: AuthSession): Promise<InboxProposal[]> {
  if (!hasRemoteApi(session)) {
    const demo = buildDemoProposal();
    return [
      {
        tripId: demo.version.trip.id,
        latestVersion: demo.version.number,
        recipient: demo.version.recipient,
        date: demo.version.date,
        title: demo.version.trip.title,
        destination: demo.version.trip.destination,
        origin: demo.version.trip.origin,
        dates: demo.version.trip.dates,
        art: demo.version.trip.art,
        openQuestions: demo.version.trip.tasks.filter((t) => t.frozenStatus !== "Answered").length,
        travelerCount: demo.version.trip.members.length,
      },
    ];
  }

  const res = await apiFetch(session, "/v1/family/trips", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = (await res.json()) as { proposals?: InboxProposal[] };
  return data.proposals ?? [];
}

export async function fetchProposalDetail(
  session: AuthSession,
  tripId: string,
  versionNumber = 2
): Promise<ProposalDetailResponse> {
  if (!hasRemoteApi(session)) {
    return buildDemoProposal();
  }
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  return (await res.json()) as ProposalDetailResponse;
}

export async function fetchTravelerTrips(session: AuthSession): Promise<Trip[]> {
  const local = loadLocalTrips();
  if (!hasRemoteApi(session)) {
    return local;
  }
  const res = await apiFetch(session, "/v1/trips", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = (await res.json()) as { trips?: Trip[] };
  const remoteTrips = data.trips ?? [];
  const merged = new Map<string, Trip>();
  for (const t of remoteTrips) merged.set(t.id, t);
  for (const t of local) {
    if (!merged.has(t.id)) merged.set(t.id, t);
  }
  return [...merged.values()];
}

export async function createTripFromRegion(
  session: AuthSession,
  regionCode: string,
  opts: { origin?: string; dates?: string } = {}
): Promise<Trip> {
  const localTrip = createAndSaveTripFromTemplate(regionCode, opts);
  if (!hasRemoteApi(session)) {
    return localTrip;
  }
  try {
    const res = await apiFetch(
      session,
      "/v1/trips",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(localTrip),
      },
      CONSUMER_MESSAGES.saveFailed
    );
    const data = (await res.json()) as { trip?: Trip };
    if (data.trip) {
      const current = loadLocalTrips().filter((t) => t.id !== localTrip.id);
      saveLocalTrips([data.trip, ...current]);
      return data.trip;
    }
    return localTrip;
  } catch {
    return localTrip;
  }
}

export async function createCustomTrip(
  session: AuthSession,
  input: {
    title: string;
    origin: string;
    destination: string;
    dates: string;
    regionCode?: string;
    nights?: number;
    stay?: string;
    reason?: string;
  }
): Promise<Trip> {
  const localTrip = createCustomLocalTrip(input);
  if (!hasRemoteApi(session)) {
    return localTrip;
  }
  const res = await apiFetch(
    session,
    "/v1/trips",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(localTrip),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = (await res.json()) as { trip?: Trip };
  if (data.trip) {
    const current = loadLocalTrips().filter((t) => t.id !== localTrip.id);
    saveLocalTrips([data.trip, ...current]);
    return data.trip;
  }
  return localTrip;
}

/**
 * Resolves a trip for traveler plan preview (`?mode=preview`) without hitting parent-only
 * `Version` endpoints (avoiding 403/404 errors on draft or template-created trips).
 */
export async function fetchTripPlanForPreview(
  session: AuthSession,
  tripId: string
): Promise<Trip> {
  const local = getLocalTripById(tripId);
  if (local && !hasRemoteApi(session)) {
    return local;
  }

  const templateMatch = PREDEFINED_TRIP_TEMPLATES.find(
    (t) => t.trip.id === tripId || t.templateId === tripId
  );
  if (templateMatch && !hasRemoteApi(session)) {
    return structuredClone(templateMatch.trip);
  }

  if (hasRemoteApi(session)) {
    try {
      const res = await apiFetch(
        session,
        `/v1/trips/${encodeURIComponent(tripId)}`,
        {},
        CONSUMER_MESSAGES.fetchFailed
      );
      const data = (await res.json()) as { trip?: Trip };
      if (data.trip) return data.trip;
    } catch (err) {
      if (local) return local;
      if (templateMatch) return structuredClone(templateMatch.trip);
      throw err;
    }
  }

  if (local) return local;
  if (templateMatch) return structuredClone(templateMatch.trip);
  return createSampleManaliTrip();
}

export async function askConcern(
  session: AuthSession,
  tripId: string,
  version: Version,
  question: string,
  language: PreferredLanguage,
  opts: { isPreview?: boolean } = {}
): Promise<ConcernAnalysis> {
  if (!hasRemoteApi(session)) {
    return matchConcernLocally(version.trip, question, language);
  }
  const payload = opts.isPreview
    ? { question, language }
    : { question, language, versionNumber: version.number };
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/ask`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    CONSUMER_MESSAGES.checkPlanFailed
  );
  const data = await safeResponseJson<{ analysis: ConcernAnalysis }>(
    res,
    CONSUMER_MESSAGES.checkPlanFailed
  );
  return data.analysis;
}

export async function submitParentFeedback(
  session: AuthSession,
  tripId: string,
  versionNumber: number,
  payload: { item: string; text: string; action: "Ask" | "Change" | "Looks good" | "Let’s talk" }
): Promise<Feedback> {
  if (!hasRemoteApi(session)) {
    return {
      ...payload,
      date: "Just now",
      authorName: session.name,
    };
  }
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}/feedback`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    CONSUMER_MESSAGES.feedbackFailed
  );
  const data = (await res.json()) as { feedback: Feedback };
  return data.feedback;
}

export async function requestVoicePresignedUrl(
  session: AuthSession,
  languageCode: VoiceLanguageCode
): Promise<{ url: string; sampleRate: number }> {
  const res = await apiFetch(
    session,
    "/v1/voice/presign",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ languageCode, sampleRate: 16000 }),
    },
    CONSUMER_MESSAGES.voiceUnavailable
  );
  return (await res.json()) as { url: string; sampleRate: number };
}

export const requestTranscribePresignedUrl = requestVoicePresignedUrl;

// ============================================================================
// Profile & Family/Friends Circle Endpoints
// ============================================================================

export async function fetchRemoteProfileStatus(session: AuthSession): Promise<{
  profile: UserProfile;
  exists: boolean;
}> {
  const local = loadLocalProfile();
  if (!hasRemoteApi(session)) {
    return { profile: local, exists: false };
  }
  const res = await apiFetch(session, "/v1/profile", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = await safeResponseJson<{ profile: UserProfile; exists?: boolean }>(
    res,
    CONSUMER_MESSAGES.fetchFailed
  );
  const exists = Boolean(data.exists);
  const merged = exists ? data.profile : { ...data.profile, ...local, userSub: data.profile.userSub };
  saveLocalProfile(merged);
  return { profile: merged, exists };
}

export async function fetchProfile(session: AuthSession): Promise<UserProfile> {
  const { profile } = await fetchRemoteProfileStatus(session);
  return profile;
}

export async function loadDashboardData(session: AuthSession): Promise<{
  profile: UserProfile;
  proposals: InboxProposal[];
  trips: Trip[];
  circle: CircleConnection[];
}> {
  const resolvedProfile = !isGuestSession(session)
    ? await fetchProfile(session)
    : loadLocalProfile();

  const [proposals, trips, circle] = await Promise.all([
    fetchInbox(session),
    resolvedProfile.role === "traveler" ? fetchTravelerTrips(session) : Promise.resolve([]),
    fetchCircle(session),
  ]);

  return { profile: resolvedProfile, proposals, trips, circle };
}

export async function saveProfile(
  session: AuthSession,
  input: {
    displayName: string;
    email?: string;
    role: UserRole;
    homeCity: string;
    homeRegionCode?: string;
    preferredLanguage: PreferredLanguage;
    onboardingCompleted: boolean;
  }
): Promise<UserProfile> {
  const localSaved = saveLocalProfile({
    displayName: input.displayName,
    email: input.email ?? session.email,
    role: input.role,
    homeCity: input.homeCity,
    homeRegionCode: input.homeRegionCode,
    preferredLanguage: input.preferredLanguage,
    onboardingCompleted: input.onboardingCompleted,
  });
  if (!hasRemoteApi(session)) {
    return localSaved;
  }
  const res = await apiFetch(
    session,
    "/v1/profile",
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = (await res.json()) as { profile: UserProfile };
  saveLocalProfile(data.profile);
  return data.profile;
}

export async function fetchCircle(session: AuthSession): Promise<CircleConnection[]> {
  if (!hasRemoteApi(session)) {
    return loadLocalCircle();
  }
  const res = await apiFetch(session, "/v1/circle", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = (await res.json()) as { connections?: CircleConnection[] };
  return data.connections ?? [];
}

export async function addCircleContact(
  session: AuthSession,
  input: {
    displayName: string;
    email?: string;
    relation: CircleRelation;
    role: UserRole;
  }
): Promise<CircleConnection> {
  if (!hasRemoteApi(session)) {
    return addLocalCircleContact(input);
  }
  const res = await apiFetch(
    session,
    "/v1/circle",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName: input.displayName.trim(),
        email: input.email?.trim() ? input.email.trim().toLowerCase() : undefined,
        relation: input.relation,
        role: input.role,
      }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = (await res.json()) as { connection: CircleConnection };
  return data.connection;
}

export async function removeCircleContact(
  session: AuthSession,
  connectionId: string
): Promise<void> {
  if (!hasRemoteApi(session)) {
    removeLocalCircleContact(connectionId);
    return;
  }
  await apiFetch(
    session,
    `/v1/circle/${encodeURIComponent(connectionId)}`,
    { method: "DELETE" },
    CONSUMER_MESSAGES.saveFailed
  );
}

// ============================================================================
// Regions, Categorized Spots, Ratings, Highlights & Photo Uploads
// ============================================================================

export async function fetchRegions(session: AuthSession): Promise<{
  regions: IndiaRegion[];
  templates: PredefinedTripPlan[];
}> {
  if (!hasRemoteApi(session)) {
    return {
      regions: [...INDIA_REGIONS],
      templates: [...PREDEFINED_TRIP_TEMPLATES],
    };
  }
  try {
    const res = await apiFetch(session, "/v1/regions", {}, CONSUMER_MESSAGES.fetchFailed);
    const data = (await res.json()) as {
      regions?: IndiaRegion[];
      templates?: PredefinedTripPlan[];
    };
    return {
      regions: data.regions ?? [...INDIA_REGIONS],
      templates: data.templates ?? [...PREDEFINED_TRIP_TEMPLATES],
    };
  } catch {
    return {
      regions: [...INDIA_REGIONS],
      templates: [...PREDEFINED_TRIP_TEMPLATES],
    };
  }
}

export async function fetchRegionSpots(
  session: AuthSession,
  regionCode: string,
  opts: { category?: SpotCategory | "all"; discover?: boolean; query?: string } = {}
): Promise<Spot[]> {
  const category = opts.category && opts.category !== "all" ? opts.category : undefined;
  if (!hasRemoteApi(session)) {
    const base = listLocalRegionSpots(regionCode, category);
    if (!opts.discover && opts.query?.trim()) {
      const q = opts.query.trim().toLowerCase();
      return base.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q) ||
          s.summary.toLowerCase().includes(q)
      );
    }
    return base;
  }

  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (opts.discover) params.set("discover", "true");
  if (opts.query?.trim()) params.set("q", opts.query.trim());
  const qs = params.toString();
  const res = await apiFetch(
    session,
    `/v1/regions/${encodeURIComponent(regionCode)}/spots${qs ? `?${qs}` : ""}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = (await res.json()) as { spots?: Spot[] };
  return data.spots ?? [];
}

export async function createSpot(
  session: AuthSession,
  input: {
    regionCode: string;
    name: string;
    category: SpotCategory;
    city: string;
    address?: string;
    summary: string;
    tags?: string[];
    mediaIds?: string[];
    photoUrls?: string[];
  }
): Promise<Spot> {
  if (!hasRemoteApi(session)) {
    return createLocalSpot(input);
  }
  const res = await apiFetch(
    session,
    `/v1/regions/${encodeURIComponent(input.regionCode)}/spots`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regionCode: input.regionCode,
        name: input.name,
        category: input.category,
        city: input.city,
        address: input.address ?? "",
        summary: input.summary,
        tags: input.tags ?? [],
        mediaIds: input.mediaIds ?? [],
      }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = (await res.json()) as { spot: Spot };
  return data.spot;
}

export async function rateSpot(
  session: AuthSession,
  spot: Spot,
  rating: number,
  note?: string
): Promise<Spot> {
  if (!hasRemoteApi(session)) {
    return rateLocalSpot(spot, rating);
  }
  const res = await apiFetch(
    session,
    `/v1/spots/${encodeURIComponent(spot.id)}/rate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rating, note, spot }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = (await res.json()) as { spot: Spot };
  return data.spot;
}

export async function toggleSpotHighlight(
  session: AuthSession,
  spot: Spot
): Promise<{ spot: Spot; highlighted: boolean }> {
  if (!hasRemoteApi(session)) {
    return toggleLocalSpotHighlight(spot);
  }
  const res = await apiFetch(
    session,
    `/v1/spots/${encodeURIComponent(spot.id)}/highlight`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spot }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return (await res.json()) as { spot: Spot; highlighted: boolean };
}

export async function uploadPhoto(
  session: AuthSession,
  file: File,
  scope: MediaScope,
  targetId: string
): Promise<{ mediaId?: string; previewUrl: string }> {
  const validation = validateImageFile(file);
  if (!validation.valid || !validation.contentType) {
    throw new Error(validation.error ?? CONSUMER_MESSAGES.invalidImageType);
  }

  if (!hasRemoteApi(session)) {
    const previewUrl = await readImageFileAsPreview(file);
    return { previewUrl };
  }

  const presignRes = await apiFetch(
    session,
    "/v1/media/presign",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope,
        targetId,
        contentType: validation.contentType,
        fileSizeBytes: file.size,
        fileName: file.name,
      }),
    },
    CONSUMER_MESSAGES.uploadFailed
  );

  const presigned = await safeResponseJson<PresignMediaResponse>(
    presignRes,
    CONSUMER_MESSAGES.uploadFailed
  );
  if (!presigned?.uploadUrl || !presigned?.mediaId) {
    throw new Error(CONSUMER_MESSAGES.uploadFailed);
  }
  let putRes: Response;
  try {
    putRes = await fetch(presigned.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": validation.contentType },
      body: file,
    });
  } catch {
    throw new Error(CONSUMER_MESSAGES.uploadFailed);
  }

  if (!putRes.ok) {
    throw new Error(CONSUMER_MESSAGES.uploadFailed);
  }

  return {
    mediaId: presigned.mediaId,
    previewUrl: presigned.previewUrl,
  };
}

// ============================================================================
// Regional Community Threads & Comments
// ============================================================================

export async function fetchRegionThreads(
  session: AuthSession,
  regionCode: string
): Promise<CommunityThread[]> {
  if (!hasRemoteApi(session)) {
    return listLocalRegionThreads(regionCode);
  }
  const res = await apiFetch(
    session,
    `/v1/regions/${encodeURIComponent(regionCode)}/threads`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = (await res.json()) as { threads?: CommunityThread[] };
  return data.threads ?? [];
}

export async function createThread(
  session: AuthSession,
  input: {
    regionCode: string;
    title: string;
    body: string;
    postType: CommunityPostType;
    spotId?: string;
    spotName?: string;
    mediaIds?: string[];
    photoUrls?: string[];
    tags?: string[];
  }
): Promise<CommunityThread> {
  if (!hasRemoteApi(session)) {
    return createLocalThread(input);
  }
  const res = await apiFetch(
    session,
    `/v1/regions/${encodeURIComponent(input.regionCode)}/threads`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        regionCode: input.regionCode,
        title: input.title,
        body: input.body,
        postType: input.postType,
        spotId: input.spotId,
        spotName: input.spotName,
        mediaIds: input.mediaIds ?? [],
        tags: input.tags ?? [],
      }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = (await res.json()) as { thread: CommunityThread };
  return data.thread;
}

export async function fetchThreadComments(
  session: AuthSession,
  threadId: string
): Promise<CommunityComment[]> {
  if (!hasRemoteApi(session)) {
    return listLocalThreadComments(threadId);
  }
  const res = await apiFetch(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}/comments`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = (await res.json()) as { comments?: CommunityComment[] };
  return data.comments ?? [];
}

export async function createComment(
  session: AuthSession,
  threadId: string,
  regionCode: string,
  body: string
): Promise<{ comment: CommunityComment; thread?: CommunityThread }> {
  if (!hasRemoteApi(session)) {
    const comment = createLocalComment(threadId, regionCode, body);
    return { comment };
  }
  const res = await apiFetch(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}/comments`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return (await res.json()) as { comment: CommunityComment; thread?: CommunityThread };
}

// ============================================================================
// AI Place Search & Upcoming Events
// ============================================================================

export async function searchPlaces(
  session: AuthSession,
  input: { query: string; regionCode?: string; category?: SpotCategory }
): Promise<PlaceSearchResponse> {
  if (!hasRemoteApi(session)) {
    const local = searchSeedsLocally(input);
    const region = input.regionCode ? getRegionByCode(input.regionCode) : undefined;
    const regionLabel = region ? ` in ${region.name}` : " across India";
    return {
      query: input.query,
      regionCode: input.regionCode,
      aiOverview:
        local.spots.length > 0 || local.communityMentions.length > 0
          ? `Found ${local.spots.length} curated spots and ${local.communityMentions.length} community notes matching "${input.query}"${regionLabel}.`
          : `No curated spots matched "${input.query}"${regionLabel} yet. Try a city, landmark, or food category.`,
      spots: local.spots.slice(0, 12),
      communityMentions: local.communityMentions.slice(0, 8),
      externalResults: [],
      sourcesUsed: {
        community: local.communityMentions.length > 0 || local.spots.length > 0,
        locationPlaces: false,
        webSearch: false,
        aiSynthesis: false,
      },
      searchNotice: "Showing curated spots and community discussions.",
    };
  }

  const res = await apiFetch(
    session,
    "/v1/search/places",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.fetchFailed
  );
  return (await res.json()) as PlaceSearchResponse;
}

export async function fetchUpcomingEvents(
  session: AuthSession,
  input: { regionCode?: string; query?: string } = {}
): Promise<UpcomingEventsResponse> {
  const targetRegionCode = input.regionCode ?? "IN-DL";
  if (!hasRemoteApi(session)) {
    const region = getRegionByCode(targetRegionCode) ?? INDIA_REGIONS[0];
    const query = input.query?.trim() ?? "";
    const local = searchSeedsLocally({ query, regionCode: region.code });
    const events =
      local.events.length > 0
        ? local.events
        : query
          ? []
          : SEEDED_UPCOMING_EVENTS.filter((e) => e.regionCode === region.code);
    return {
      regionCode: region.code,
      regionName: region.name,
      aiOverview:
        events.length > 0
          ? `Curated seasonal and cultural events for ${region.name} (${region.bestMonths}).`
          : `No matching events found for ${region.name} right now.`,
      events,
      externalSearchConfigured: false,
      notice: "Showing curated seasonal and cultural events.",
    };
  }

  const params = new URLSearchParams();
  if (input.regionCode) params.set("regionCode", input.regionCode);
  if (input.query?.trim()) params.set("query", input.query.trim());
  const qs = params.toString();
  const res = await apiFetch(
    session,
    `/v1/events${qs ? `?${qs}` : ""}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  return (await res.json()) as UpcomingEventsResponse;
}
