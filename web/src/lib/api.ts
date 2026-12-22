import {
  ALLOWED_IMAGE_MIMES,
  createTripFromRegionTemplate,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_SOCIAL_UPLOAD_BYTES,
  SOCIAL_ATTACHMENT_MIMES,
  type AccountStatus,
  type AdminAuditEntry,
  type AdminCurateSpotRequest,
  type AdminModerationAction,
  type AdminOverviewResponse,
  type AllowedImageMime,
  type AllowedMediaMime,
  type ChatReactionKey,
  type ChatToolPayload,
  type CircleConnection,
  type CircleRelation,
  type CommunityComment,
  type CreateThreadRequest,
  type CommunityThread,
  type ConcernAnalysis,
  type ContentReport,
  type EnrichPlaceResponse,
  type Feedback,
  type IndiaRegion,
  type MediaScope,
  type PlaceSearchResponse,
  type PredefinedTripPlan,
  type PreferredLanguage,
  type PresignMediaResponse,
  type PublishVersionRequest,
  type ReportTargetType,
  type SelfAssignableRole,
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
import { clearSession, isTokenExpired, type AuthSession } from "./auth";
import { ApiClientError, CONSUMER_MESSAGES, parseApiError } from "./errors";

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
  return process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
}

function requireBackendAndSession(session: AuthSession | null | undefined): {
  baseUrl: string;
  token: string;
} {
  const baseUrl = getApiBase();
  if (!baseUrl) {
    throw new ApiClientError(503, CONSUMER_MESSAGES.serviceUnavailable, "BACKEND_UNAVAILABLE");
  }
  if (!session?.idToken?.trim() || isTokenExpired(session.expiresAt)) {
    clearSession();
    throw new ApiClientError(401, CONSUMER_MESSAGES.signInRequired, "UNAUTHORIZED");
  }
  return { baseUrl, token: session.idToken };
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

export async function apiFetch(
  session: AuthSession,
  path: string,
  init: RequestInit = {},
  fallbackError: string = CONSUMER_MESSAGES.fetchFailed
): Promise<Response> {
  const { baseUrl, token } = requireBackendAndSession(session);
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(503, fallbackError, "NETWORK_UNAVAILABLE");
  }
  if (!res.ok) {
    if (res.status === 401) {
      clearSession();
    }
    throw await parseApiError(res, fallbackError);
  }
  return res;
}

export function validateImageFile(file: { type: string; size: number }): string | null {
  if (!(ALLOWED_IMAGE_MIMES as readonly string[]).includes(file.type)) {
    return CONSUMER_MESSAGES.invalidImageType;
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return CONSUMER_MESSAGES.imageTooLarge;
  }
  return null;
}

// ============================================================================
// Family Proposal & Trip Endpoints (Strictly Backend-Enforced)
// ============================================================================

export async function fetchInbox(session: AuthSession): Promise<InboxProposal[]> {
  const res = await apiFetch(session, "/v1/family/trips", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = await safeResponseJson<{ proposals?: InboxProposal[] }>(res);
  return data.proposals ?? [];
}

export async function fetchProposalDetail(
  session: AuthSession,
  tripId: string,
  versionNumber = 1
): Promise<ProposalDetailResponse> {
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  return safeResponseJson<ProposalDetailResponse>(res);
}

export async function fetchProposalHistory(session: AuthSession, tripId: string): Promise<Version[]> {
  const res = await apiFetch(session, `/v1/trips/${encodeURIComponent(tripId)}/versions`);
  const data = await safeResponseJson<{ versions: Version[] }>(res);
  return data.versions;
}

export async function publishProposal(
  session: AuthSession,
  tripId: string,
  input: Omit<PublishVersionRequest, "recipientEmail">
): Promise<Version> {
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ version: Version }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.version;
}

export async function revokeProposal(
  session: AuthSession,
  tripId: string,
  versionNumber: number
): Promise<void> {
  await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}`,
    { method: "DELETE" },
    CONSUMER_MESSAGES.saveFailed
  );
}

export async function fetchTripPlanForPreview(
  session: AuthSession,
  tripId: string
): Promise<Trip> {
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = await safeResponseJson<{ trip: Trip }>(res);
  return data.trip;
}

export async function fetchTrips(session: AuthSession): Promise<Trip[]> {
  const res = await apiFetch(session, "/v1/trips", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = await safeResponseJson<{ trips?: Trip[] }>(res);
  return data.trips ?? [];
}

export async function createTripFromRegion(
  session: AuthSession,
  regionCode: string,
  overrides?: { title?: string; origin?: string; dates?: string }
): Promise<Trip> {
  const base = createTripFromRegionTemplate(regionCode);
  const candidate: Trip = {
    ...base,
    id: "",
    title: overrides?.title?.trim() || base.title,
    origin: overrides?.origin?.trim() || base.origin,
    dates: overrides?.dates?.trim() || base.dates,
    members: [{ name: session.name || "You", going: true, consent: true }],
  };
  const res = await apiFetch(
    session,
    "/v1/trips",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(candidate),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ trip: Trip }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.trip;
}

export async function createCustomTrip(
  session: AuthSession,
  input: {
    title: string;
    origin: string;
    destination: string;
    dates: string;
    regionCode?: string;
    category?: string;
    reason?: string;
    budget?: number;
    destinationCoords?: Trip["destinationCoords"];
  }
): Promise<Trip> {
  const candidate: Trip = {
    id: "",
    title: input.title.trim(),
    origin: input.origin.trim(),
    destination: input.destination.trim(),
    dates: input.dates.trim(),
    budget: input.budget ?? 0,
    destinationCoords: input.destinationCoords,
    reason: input.reason?.trim() ?? "",
    art: 0,
    category: input.category ?? "Winter",
    regionCode: input.regionCode,
    isPredefined: false,
    members: [{ name: session.name || "You", going: true, consent: true }],
    options: [
      {
        name: "Primary Plan",
        stay: "",
        rooms: 1,
        nights: 2,
        bus: "",
        departure: "",
        outing: "",
        backup: "",
        itinerary: [],
        prices: [],
        end: "",
        transfer: 45,
        buffer: 30,
      },
    ],
    selected: 0,
    tasks: [
      ["Stay", "Where will we stay and what are the check-in rules?"],
      ["Return", "How will we get home and when do we leave?"],
      ["Budget", "Which costs still need a quote?"],
      ["Personal", "When will we check in with family?"],
    ].map(([item, question]) => ({
      id: "starter-" + item.toLowerCase(), item, question, owner: "", due: "",
      required: true, visible: true, answers: [],
    })),
    versions: [],
    checkIns: [],
    revision: 1,
  };
  const res = await apiFetch(
    session,
    "/v1/trips",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(candidate),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ trip: Trip }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.trip;
}

export async function askConcern(
  session: AuthSession,
  tripId: string,
  question: string,
  language: VoiceLanguageCode | "hinglish",
  versionNumber?: number,
  options?: { resetConversation?: boolean; signal?: AbortSignal; allowTripEdits?: boolean }
): Promise<ConcernAnalysis> {
  const payload: {
    question: string;
    language: VoiceLanguageCode | "hinglish";
    versionNumber?: number;
    resetConversation?: boolean;
    allowTripEdits?: boolean;
  } = { question, language, allowTripEdits: options?.allowTripEdits };
  if (versionNumber !== undefined) {
    payload.versionNumber = versionNumber;
  }
  if (options?.resetConversation) {
    payload.resetConversation = true;
  }
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/ask`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: options?.signal,
    },
    CONSUMER_MESSAGES.checkPlanFailed
  );
  const data = await safeResponseJson<{ analysis: ConcernAnalysis }>(
    res,
    CONSUMER_MESSAGES.checkPlanFailed
  );
  return data.analysis;
}

export async function acceptFamilyRequest(
  session: AuthSession, trip: Trip, version: number, feedbackId: string, question: string, item: string, applyToPlan = false
): Promise<void> {
  await apiFetch(session, `/v1/trips/${encodeURIComponent(trip.id)}/versions/${version}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "Accept", expectedRevision: trip.revision, feedbackId, question, item, applyToPlan }),
  }, CONSUMER_MESSAGES.saveFailed);
}

export async function submitParentFeedback(
  session: AuthSession,
  tripId: string,
  versionNumber: number,
  input: { item: string; text: string; action: Feedback["action"] }
): Promise<Feedback> {
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/versions/${versionNumber}/feedback`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.feedbackFailed
  );
  const data = await safeResponseJson<{ feedback: Feedback }>(
    res,
    CONSUMER_MESSAGES.feedbackFailed
  );
  return data.feedback;
}

export async function requestVoicePresignedUrl(
  session: AuthSession,
  languageCode: VoiceLanguageCode
): Promise<{ url: string; expiresAt: string; languageCode: string; sampleRate: number }> {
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
  return safeResponseJson(res, CONSUMER_MESSAGES.voiceUnavailable);
}

// ============================================================================
// Profile & Family/Friends Circle Endpoints
// ============================================================================

export async function fetchRemoteProfileStatus(
  session: AuthSession
): Promise<{ profile: UserProfile; exists: boolean }> {
  const res = await apiFetch(session, "/v1/profile", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = await safeResponseJson<{ profile: UserProfile; exists?: boolean }>(res);
  return {
    profile: data.profile,
    exists: data.exists ?? Boolean(data.profile?.onboardingCompleted),
  };
}

export async function fetchProfile(session: AuthSession): Promise<UserProfile> {
  const { profile } = await fetchRemoteProfileStatus(session);
  return profile;
}

export async function saveProfile(
  session: AuthSession,
  input: {
    displayName: string;
    email?: string;
    role: SelfAssignableRole;
    homeCity: string;
    homeRegionCode?: string;
    preferredLanguage: PreferredLanguage;
    bio?: string;
    theme?: UserProfile["theme"];
    onboardingCompleted: boolean;
    avatarUrl?: string;
    avatarMediaId?: string | null;
  }
): Promise<UserProfile> {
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
  const data = await safeResponseJson<{ profile: UserProfile }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.profile;
}

export async function fetchCircle(session: AuthSession): Promise<CircleConnection[]> {
  const res = await apiFetch(session, "/v1/circle", {}, CONSUMER_MESSAGES.fetchFailed);
  const data = await safeResponseJson<{ connections?: CircleConnection[] }>(res);
  return data.connections ?? [];
}

export async function addCircleContact(
  session: AuthSession,
  input: {
    displayName: string;
    email?: string;
    phone?: string;
    relation: CircleRelation;
    role: SelfAssignableRole;
  }
): Promise<CircleConnection> {
  const res = await apiFetch(
    session,
    "/v1/circle",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ connection: CircleConnection }>(
    res,
    CONSUMER_MESSAGES.saveFailed
  );
  return data.connection;
}

export async function removeCircleContact(
  session: AuthSession,
  connectionId: string
): Promise<void> {
  await apiFetch(
    session,
    `/v1/circle/${encodeURIComponent(connectionId)}`,
    { method: "DELETE" },
    CONSUMER_MESSAGES.saveFailed
  );
}

// ============================================================================
// Regions, Spots, Ratings, Highlights & Community Endpoints
// ============================================================================

export async function fetchRegions(
  session: AuthSession,
  typeFilter?: "state" | "ut"
): Promise<{ regions: IndiaRegion[]; templates: PredefinedTripPlan[] }> {
  const query = typeFilter ? `?type=${encodeURIComponent(typeFilter)}` : "";
  const res = await apiFetch(session, `/v1/regions${query}`, {}, CONSUMER_MESSAGES.fetchFailed);
  return safeResponseJson<{ regions: IndiaRegion[]; templates: PredefinedTripPlan[] }>(res);
}

export async function fetchRegionSpots(
  session: AuthSession,
  regionCode: string,
  opts: { category?: SpotCategory | "all"; discover?: boolean; query?: string } = {}
): Promise<Spot[]> {
  const params = new URLSearchParams();
  if (opts.category && opts.category !== "all") params.set("category", opts.category);
  if (opts.discover) params.set("discover", "true");
  if (opts.query?.trim()) params.set("q", opts.query.trim());
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await apiFetch(
    session,
    `/v1/regions/${encodeURIComponent(regionCode)}/spots${qs}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = await safeResponseJson<{ spots?: Spot[] }>(res);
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
  }
): Promise<Spot> {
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
  const data = await safeResponseJson<{ spot: Spot }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.spot;
}

export async function rateSpot(
  session: AuthSession,
  spotId: string,
  rating: number,
  note?: string,
  fallbackSpot?: Spot
): Promise<Spot> {
  const res = await apiFetch(
    session,
    `/v1/spots/${encodeURIComponent(spotId)}/rate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rating,
        ...(note ? { note } : {}),
        ...(fallbackSpot ? { spot: fallbackSpot } : {}),
      }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ spot: Spot }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.spot;
}

export async function toggleSpotHighlight(
  session: AuthSession,
  spotId: string,
  fallbackSpot?: Spot
): Promise<{ spot: Spot; highlighted: boolean }> {
  const res = await apiFetch(
    session,
    `/v1/spots/${encodeURIComponent(spotId)}/highlight`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fallbackSpot ? { spot: fallbackSpot } : {}),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return safeResponseJson<{ spot: Spot; highlighted: boolean }>(res, CONSUMER_MESSAGES.saveFailed);
}

export async function fetchRegionThreads(
  session: AuthSession,
  regionCode: string
): Promise<CommunityThread[]> {
  const res = await apiFetch(
    session,
    `/v1/regions/${encodeURIComponent(regionCode)}/threads`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = await safeResponseJson<{ threads?: CommunityThread[] }>(res);
  return data.threads ?? [];
}

export async function fetchPhotoFeed(
  session: AuthSession,
  filters: { regionCode?: string; authorSub?: string; albumId?: string; cursor?: string; q?: string }
): Promise<{ threads: CommunityThread[]; nextCursor?: string }> {
  const query = new URLSearchParams();
  if (filters.regionCode) query.set("regionCode", filters.regionCode);
  if (filters.authorSub) query.set("authorSub", filters.authorSub);
  if (filters.q) query.set("q", filters.q);
  if (filters.albumId) query.set("albumId", filters.albumId);
  if (filters.cursor) query.set("cursor", filters.cursor);
  const res = await apiFetch(session, `/v1/feed${query.size ? `?${query}` : ""}`);
  return safeResponseJson<{ threads: CommunityThread[]; nextCursor?: string }>(res);
}

export async function createThread(
  session: AuthSession,
  input: Omit<CreateThreadRequest, "tags" | "mediaIds"> &
    Partial<Pick<CreateThreadRequest, "tags" | "mediaIds">>
): Promise<CommunityThread> {
  const res = await apiFetch(
    session,
    `/v1/regions/${encodeURIComponent(input.regionCode)}/threads`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...input,
        tags: input.tags ?? [],
        mediaIds: input.mediaIds ?? [],
      }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ thread: CommunityThread }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.thread;
}

export async function updateThread(
  session: AuthSession,
  threadId: string,
  input: {
    title?: string;
    body?: string;
    spotName?: string | null;
    visibility?: CommunityThread["visibility"];
    audienceSubs?: string[];
    taggedSubs?: string[];
  }
): Promise<CommunityThread> {
  const res = await apiFetch(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ thread: CommunityThread }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.thread;
}

export async function deleteThread(session: AuthSession, threadId: string): Promise<void> {
  await apiFetch(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}`,
    { method: "DELETE" },
    CONSUMER_MESSAGES.saveFailed
  );
}

export async function uploadStoryMedia(
  session: AuthSession,
  file: File,
  regionCode: string
): Promise<{ mediaId: string; previewUrl: string }> {
  const contentType = file.type || "image/jpeg";
  const presignRes = await apiFetch(
    session,
    "/v1/media/presign",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: "thread",
        targetId: regionCode,
        contentType,
        fileSizeBytes: file.size,
        fileName: file.name,
      }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const presign = await safeResponseJson<{ mediaId: string; uploadUrl: string; previewUrl: string }>(
    presignRes,
    CONSUMER_MESSAGES.saveFailed
  );
  const uploadRes = await fetch(presign.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!uploadRes.ok) {
    throw new Error("Could not upload media. Try again.");
  }
  return { mediaId: presign.mediaId, previewUrl: presign.previewUrl };
}

export async function fetchThreadComments(
  session: AuthSession,
  threadId: string
): Promise<{ thread?: CommunityThread; comments: CommunityComment[] }> {
  const res = await apiFetch(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}/comments`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = await safeResponseJson<{ thread?: CommunityThread; comments?: CommunityComment[] }>(res);
  return { thread: data.thread, comments: data.comments ?? [] };
}

export async function createComment(
  session: AuthSession,
  threadId: string,
  body: string
): Promise<{ comment: CommunityComment; thread?: CommunityThread }> {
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
  return safeResponseJson<{ comment: CommunityComment; thread?: CommunityThread }>(
    res,
    CONSUMER_MESSAGES.saveFailed
  );
}

export async function submitContentReport(
  session: AuthSession,
  input: {
    targetType: ReportTargetType;
    targetId: string;
    regionCode?: string;
    reason: string;
    details?: string;
  }
): Promise<ContentReport> {
  const res = await apiFetch(
    session,
    "/v1/reports",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ report: ContentReport }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.report;
}

// ============================================================================
// Photo Upload (Presigned Storage)
// ============================================================================

export async function uploadPhoto(
  session: AuthSession,
  file: File,
  scope: MediaScope,
  targetId: string
): Promise<{ mediaId: string; previewUrl: string }> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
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
        contentType: file.type as AllowedImageMime,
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

  let putRes: Response;
  try {
    putRes = await fetch(presigned.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
  } catch {
    throw new Error(CONSUMER_MESSAGES.uploadFailed);
  }
  if (!putRes.ok) {
    throw new Error(CONSUMER_MESSAGES.uploadFailed);
  }
  return { mediaId: presigned.mediaId, previewUrl: presigned.previewUrl };
}

// ============================================================================
// AI Place Search & Upcoming Events
// ============================================================================

export async function searchPlaces(
  session: AuthSession,
  input: { query: string; regionCode?: string; category?: SpotCategory }
): Promise<PlaceSearchResponse> {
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
  return safeResponseJson<PlaceSearchResponse>(res);
}

export async function fetchUpcomingEvents(
  session: AuthSession,
  input: { regionCode: string; query?: string }
): Promise<UpcomingEventsResponse> {
  const params = new URLSearchParams({ regionCode: input.regionCode });
  if (input.query?.trim()) params.set("query", input.query.trim());
  const res = await apiFetch(
    session,
    `/v1/events?${params.toString()}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  return safeResponseJson<UpcomingEventsResponse>(res);
}

// ============================================================================
// Dashboard Hydration (Strictly Backend-Enforced, Role-Aware)
// ============================================================================

export async function loadDashboardData(session: AuthSession): Promise<{
  profile: UserProfile;
  proposals: InboxProposal[];
  trips: Trip[];
  circle: CircleConnection[];
}> {
  const [profile, proposals, circle] = await Promise.all([
    fetchProfile(session),
    fetchInbox(session),
    fetchCircle(session),
  ]);

  const canManageTrips = profile.role !== "parent" || session.groups.includes("admin");
  const trips = canManageTrips ? await fetchTrips(session) : [];
  return { profile, proposals, trips, circle };
}

// ============================================================================
// Admin Control Portal Endpoints (Strictly Admin-Role Guarded)
// ============================================================================

export async function fetchAdminOverview(session: AuthSession): Promise<AdminOverviewResponse> {
  const res = await apiFetch(session, "/v1/admin/overview", {}, CONSUMER_MESSAGES.fetchFailed);
  return safeResponseJson<AdminOverviewResponse>(res);
}

export async function fetchAdminUsers(
  session: AuthSession,
  filters: { role?: string; status?: string; q?: string; cursor?: string; limit?: number } = {}
): Promise<{ users: UserProfile[]; nextCursor?: string }> {
  const params = new URLSearchParams();
  if (filters.role && filters.role !== "all") params.set("role", filters.role);
  if (filters.status && filters.status !== "all") params.set("status", filters.status);
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.cursor) params.set("cursor", filters.cursor);
  if (filters.limit) params.set("limit", String(filters.limit));
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await apiFetch(session, `/v1/admin/users${qs}`, {}, CONSUMER_MESSAGES.fetchFailed);
  const data = await safeResponseJson<{ users?: UserProfile[]; nextCursor?: string }>(res);
  return { users: data.users ?? [], nextCursor: data.nextCursor };
}

export async function updateAdminUser(
  session: AuthSession,
  userSub: string,
  input: { role?: UserRole; accountStatus?: AccountStatus; reason: string }
): Promise<{ user: UserProfile; audit: AdminAuditEntry }> {
  const res = await apiFetch(
    session,
    `/v1/admin/users/${encodeURIComponent(userSub)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return safeResponseJson(res, CONSUMER_MESSAGES.saveFailed);
}

export async function fetchAdminModeration(session: AuthSession, cursor?: string): Promise<{
  reports: ContentReport[];
  reportsHasMore?: boolean;
  reportsNextCursor?: string;
  spots: Spot[];
  threads: CommunityThread[];
  pendingMessages?: Array<{ tripId: string; message: TripMessage }>;
  pendingComments?: Array<{ threadId: string; id: string; body: string; authorName: string }>;
}> {
  const query = new URLSearchParams({ limit: "100" });
  if (cursor) query.set("cursor", cursor);
  const res = await apiFetch(session, `/v1/admin/moderation?${query}`, {}, CONSUMER_MESSAGES.fetchFailed);
  return safeResponseJson(res);
}

export async function resolveAdminReport(
  session: AuthSession,
  reportId: string,
  input: { action: AdminModerationAction; reason: string }
): Promise<{ report: ContentReport; audit: AdminAuditEntry }> {
  const res = await apiFetch(
    session,
    `/v1/admin/moderation/reports/${encodeURIComponent(reportId)}/resolve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return safeResponseJson(res, CONSUMER_MESSAGES.saveFailed);
}

export async function moderateAdminContent(
  session: AuthSession,
  targetType: "spot" | "thread" | "chat" | "comment",
  targetId: string,
  input: { action: AdminModerationAction; reason: string }
): Promise<{ audit: AdminAuditEntry }> {
  const res = await apiFetch(
    session,
    `/v1/admin/content/${encodeURIComponent(targetType)}/${encodeURIComponent(targetId)}/moderate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return safeResponseJson(res, CONSUMER_MESSAGES.saveFailed);
}

export async function createAdminCuratedSpot(
  session: AuthSession,
  input: AdminCurateSpotRequest,
  spotId?: string
): Promise<{ spot: Spot; audit: AdminAuditEntry }> {
  const res = await apiFetch(
    session,
    spotId ? "/v1/admin/spots/" + encodeURIComponent(spotId) : "/v1/admin/spots",
    {
      method: spotId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return safeResponseJson(res, CONSUMER_MESSAGES.saveFailed);
}

export async function fetchAdminAudit(
  session: AuthSession,
  limit = 100,
  cursor?: string
): Promise<{ audits: AdminAuditEntry[]; hasMore?: boolean; nextCursor?: string }> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set("cursor", cursor);
  const res = await apiFetch(
    session,
    `/v1/admin/audit?${query}`,
    {},
    CONSUMER_MESSAGES.fetchFailed
  );
  return safeResponseJson(res);
}

export type ChatMediaKind = "image" | "video" | "audio";

export async function uploadChatAttachment(
  session: AuthSession,
  file: Blob,
  fileName: string,
  mimeType: string,
  scope: "social" | "trip",
  targetId: string
): Promise<{ mediaId: string; mediaType: ChatMediaKind; previewUrl: string }> {
  const normalizedMime = mimeType.split(";")[0].trim() as AllowedMediaMime;
  if (!(SOCIAL_ATTACHMENT_MIMES as readonly string[]).includes(normalizedMime)) {
    throw new Error("Choose a JPG, PNG, WebP photo, MP4 video, or MP4/WebM voice note.");
  }
  if (file.size <= 0 || file.size > MAX_SOCIAL_UPLOAD_BYTES) {
    throw new Error("Attachment must be under 25 MB.");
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
        contentType: normalizedMime,
        fileSizeBytes: file.size,
        fileName: fileName.slice(0, 120),
      }),
    },
    CONSUMER_MESSAGES.uploadFailed
  );
  const presigned = await safeResponseJson<PresignMediaResponse>(
    presignRes,
    CONSUMER_MESSAGES.uploadFailed
  );
  const putRes = await fetch(presigned.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": normalizedMime },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(CONSUMER_MESSAGES.uploadFailed);
  }
  const mediaType: ChatMediaKind = normalizedMime.startsWith("video/")
    ? "video"
    : normalizedMime.startsWith("audio/")
      ? "audio"
      : "image";
  return { mediaId: presigned.mediaId, mediaType, previewUrl: presigned.previewUrl };
}

export async function fetchMediaPreviewUrl(session: AuthSession, mediaId: string): Promise<string> {
  const res = await apiFetch(
    session,
    `/v1/media/${encodeURIComponent(mediaId)}`,
    { cache: "no-store" },
    CONSUMER_MESSAGES.fetchFailed
  );
  const data = await safeResponseJson<{ previewUrl?: string; url?: string }>(res, CONSUMER_MESSAGES.fetchFailed);
  const url = data.previewUrl || data.url || "";
  if (!url) throw new Error(CONSUMER_MESSAGES.fetchFailed);
  return url;
}

export type TripMessage = {
  id: string;
  topic: string;
  author: string;
  sentAt: string;
  text: string;
  moderationStatus?: "active" | "pending";
  toolPayload?: ChatToolPayload;
  tags?: string[];
  mediaId?: string;
  mediaType?: ChatMediaKind;
  viewOnce?: boolean;
  viewedBy?: string[];
  reactions?: Record<string, string[]>;
};

export async function tripRoom(
  session: AuthSession,
  id: string,
  body?: {
    topic?: string;
    text: string;
    tags?: string[];
    toolPayload?: ChatToolPayload;
    mediaId?: string;
    mediaType?: ChatMediaKind;
    viewOnce?: boolean;
  },
  cursor?: string
) {
  const query = !body && cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  const res = await apiFetch(
    session,
    "/v1/trips/" + encodeURIComponent(id) + "/messages" + query,
    body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" }
  );
  return safeResponseJson<{
    messages?: TripMessage[];
    message?: TripMessage;
    answer?: TripMessage;
    nextCursor?: string;
    pendingReview?: boolean;
    owner?: boolean;
    members?: { userSub: string; name: string }[];
  }>(res);
}

export async function voteTripPoll(
  session: AuthSession,
  tripId: string,
  messageId: string,
  optionId: string
): Promise<TripMessage> {
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/messages/${encodeURIComponent(messageId)}/vote`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionId }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ message: TripMessage }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.message;
}

export async function reactTripMessage(
  session: AuthSession,
  tripId: string,
  messageId: string,
  reaction: ChatReactionKey
): Promise<TripMessage> {
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/messages/${encodeURIComponent(messageId)}/react`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reaction }),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ message: TripMessage }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.message;
}

export async function markTripMessageViewed(
  session: AuthSession,
  tripId: string,
  messageId: string
): Promise<TripMessage> {
  const res = await apiFetch(
    session,
    `/v1/trips/${encodeURIComponent(tripId)}/messages/${encodeURIComponent(messageId)}/view`,
    { method: "POST" },
    CONSUMER_MESSAGES.saveFailed
  );
  const data = await safeResponseJson<{ message: TripMessage }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.message;
}

export interface LocationSearchResult {
  placeId: string;
  name: string;
  city: string;
  address: string;
  latitude: number;
  longitude: number;
  mapUrl: string;
  category: string;
}

export async function searchLocationPlaces(
  session: AuthSession,
  query: string,
  regionCode?: string
): Promise<LocationSearchResult[]> {
  if (query.trim().length < 2) return [];
  const params = new URLSearchParams({ q: query.trim() });
  if (regionCode) params.set("regionCode", regionCode);
  const res = await apiFetch(session, `/v1/location/search?${params.toString()}`, { cache: "no-store" });
  const data = await safeResponseJson<{ places?: LocationSearchResult[] }>(res, CONSUMER_MESSAGES.fetchFailed);
  return data.places ?? [];
}

export async function estimateLocationRoute(
  session: AuthSession,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  mode?: string
): Promise<{ distanceKm: number; estimatedMinutes: number; etaLabel: string; basis: string }> {
  const res = await apiFetch(session, "/v1/location/route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, ...(mode ? { mode } : {}) }),
  });
  return safeResponseJson(res, CONSUMER_MESSAGES.fetchFailed);
}

export interface TripQuickUpdate {
  id: string;
  tripId: string;
  authorSub?: string;
  authorName: string;
  kind: string;
  message: string;
  createdAt: string;
  nextUpdateAtIso?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  checkpointName?: string;
  autoDetected?: boolean;
  mediaId?: string;
  mediaType?: ChatMediaKind;
  viewOnce?: boolean;
  viewedBy?: string[];
}

export async function fetchTripUpdates(session: AuthSession, tripId: string): Promise<TripQuickUpdate[]> {
  const res = await apiFetch(session, `/v1/trips/${encodeURIComponent(tripId)}/updates`, { cache: "no-store" });
  const data = await safeResponseJson<{ updates?: TripQuickUpdate[] }>(res, CONSUMER_MESSAGES.fetchFailed);
  return data.updates ?? [];
}

export async function postTripUpdate(
  session: AuthSession,
  tripId: string,
  payload: {
    message: string;
    kind: "departed" | "arrived" | "hotel_checkin" | "meal" | "plans_changed" | "away" | "live_location" | "custom";
    nextUpdateAtIso?: string;
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    checkpointName?: string;
    autoDetected?: boolean;
    mediaId?: string;
    mediaType?: ChatMediaKind;
    viewOnce?: boolean;
  }
): Promise<TripQuickUpdate> {
  const res = await apiFetch(session, `/v1/trips/${encodeURIComponent(tripId)}/updates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }, CONSUMER_MESSAGES.saveFailed);
  const data = await safeResponseJson<{ update: TripQuickUpdate }>(res, CONSUMER_MESSAGES.saveFailed);
  return data.update;
}

export async function toggleThreadHelpful(
  session: AuthSession,
  threadId: string
): Promise<{ threadId: string; likeCount: number; likedByUser: boolean }> {
  const res = await apiFetch(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}/helpful`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
    CONSUMER_MESSAGES.saveFailed
  );
  return safeResponseJson(res, CONSUMER_MESSAGES.saveFailed);
}

export async function enrichPlace(
  session: AuthSession,
  input: { name: string; city?: string; regionCode?: string; kind?: "stay" | "restaurant" | "route" | "activity" }
): Promise<EnrichPlaceResponse> {
  const res = await apiFetch(
    session,
    "/v1/places/enrich",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.fetchFailed
  );
  return safeResponseJson<EnrichPlaceResponse>(res);
}

export async function updateAdminRegionPoster(
  session: AuthSession,
  regionCode: string,
  input: { posterMediaId?: string | null; reason: string }
): Promise<{ regionCode: string; posterMediaId: string | null; posterUrl: string | null }> {
  const res = await apiFetch(
    session,
    `/v1/admin/regions/${encodeURIComponent(regionCode)}/poster`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
    CONSUMER_MESSAGES.saveFailed
  );
  return safeResponseJson(res, CONSUMER_MESSAGES.saveFailed);
}

export async function addTripFriend(session: AuthSession, id: string, friend: CircleConnection) {
  await apiFetch(session, "/v1/trips/" + encodeURIComponent(id) + "/members", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({userSub:friend.contactSub, name:friend.displayName}),
  });
}

export async function removeTripFriend(session: AuthSession, id:string, userSub:string) {
  await apiFetch(session, "/v1/trips/"+encodeURIComponent(id)+"/members?userSub="+encodeURIComponent(userSub), {method:"DELETE"});
}

export async function plannerCount(session: AuthSession, regionCode:string) {
  const res = await apiFetch(session,"/v1/planner-counts?regionCode="+encodeURIComponent(regionCode));
  const data = await safeResponseJson<{regionCode:string;plannersAtLeast:number|null}>(res);
  const n = data.plannersAtLeast;
  return data.regionCode===regionCode && n && Number.isSafeInteger(n) && n>=100 ? Math.floor(n/100)*100 : null;
}
