import type {
  CommunityComment,
  CommunityThread,
  ContentReport,
  CreateThreadRequest,
  EnrichPlaceResponse,
  IndiaRegion,
  PlaceSearchResponse,
  PredefinedTripPlan,
  ReportTargetType,
  Spot,
  SpotCategory,
  UpcomingEventsResponse,
} from "@jaaukya/shared";
import type { AuthSession } from "../auth";
import { CONSUMER_MESSAGES } from "../errors";
import { apiFetch, apiJson } from "./client";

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

export async function fetchRegions(
  session: AuthSession,
  typeFilter?: "state" | "ut"
): Promise<{ regions: IndiaRegion[]; templates: PredefinedTripPlan[] }> {
  const query = typeFilter ? `?type=${encodeURIComponent(typeFilter)}` : "";
  return apiJson(session, `/v1/regions${query}`);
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
  const data = await apiJson<{ spots?: Spot[] }>(
    session,
    `/v1/regions/${encodeURIComponent(regionCode)}/spots${qs}`
  );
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
  const data = await apiJson<{ spot: Spot }>(
    session,
    `/v1/regions/${encodeURIComponent(input.regionCode)}/spots`,
    {
      method: "POST",
      body: {
        regionCode: input.regionCode,
        name: input.name,
        category: input.category,
        city: input.city,
        address: input.address ?? "",
        summary: input.summary,
        tags: input.tags ?? [],
        mediaIds: input.mediaIds ?? [],
      },
      fallbackError: CONSUMER_MESSAGES.saveFailed,
    }
  );
  return data.spot;
}

export async function rateSpot(
  session: AuthSession,
  spotId: string,
  rating: number,
  note?: string,
  fallbackSpot?: Spot
): Promise<Spot> {
  const data = await apiJson<{ spot: Spot }>(
    session,
    `/v1/spots/${encodeURIComponent(spotId)}/rate`,
    {
      method: "POST",
      body: {
        rating,
        ...(note ? { note } : {}),
        ...(fallbackSpot ? { spot: fallbackSpot } : {}),
      },
      fallbackError: CONSUMER_MESSAGES.saveFailed,
    }
  );
  return data.spot;
}

export async function toggleSpotHighlight(
  session: AuthSession,
  spotId: string,
  fallbackSpot?: Spot
): Promise<{ spot: Spot; highlighted: boolean }> {
  return apiJson(session, `/v1/spots/${encodeURIComponent(spotId)}/highlight`, {
    method: "POST",
    body: fallbackSpot ? { spot: fallbackSpot } : {},
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
}

export async function fetchRegionThreads(
  session: AuthSession,
  regionCode: string
): Promise<CommunityThread[]> {
  const data = await apiJson<{ threads?: CommunityThread[] }>(
    session,
    `/v1/regions/${encodeURIComponent(regionCode)}/threads`
  );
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
  return apiJson(session, `/v1/feed${query.size ? `?${query}` : ""}`);
}

export async function createThread(
  session: AuthSession,
  input: Omit<CreateThreadRequest, "tags" | "mediaIds"> &
    Partial<Pick<CreateThreadRequest, "tags" | "mediaIds">>
): Promise<CommunityThread> {
  const data = await apiJson<{ thread: CommunityThread }>(
    session,
    `/v1/regions/${encodeURIComponent(input.regionCode)}/threads`,
    {
      method: "POST",
      body: { ...input, tags: input.tags ?? [], mediaIds: input.mediaIds ?? [] },
      fallbackError: CONSUMER_MESSAGES.saveFailed,
    }
  );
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
  const data = await apiJson<{ thread: CommunityThread }>(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}`,
    { method: "PATCH", body: input, fallbackError: CONSUMER_MESSAGES.saveFailed }
  );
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

export async function fetchThreadComments(
  session: AuthSession,
  threadId: string
): Promise<{ thread?: CommunityThread; comments: CommunityComment[] }> {
  const data = await apiJson<{ thread?: CommunityThread; comments?: CommunityComment[] }>(
    session,
    `/v1/threads/${encodeURIComponent(threadId)}/comments`
  );
  return { thread: data.thread, comments: data.comments ?? [] };
}

export async function createComment(
  session: AuthSession,
  threadId: string,
  body: string
): Promise<{ comment: CommunityComment; thread?: CommunityThread }> {
  return apiJson(session, `/v1/threads/${encodeURIComponent(threadId)}/comments`, {
    method: "POST",
    body: { body },
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
}

export async function toggleThreadHelpful(
  session: AuthSession,
  threadId: string
): Promise<{ threadId: string; likeCount: number; likedByUser: boolean }> {
  return apiJson(session, `/v1/threads/${encodeURIComponent(threadId)}/helpful`, {
    method: "POST",
    body: {},
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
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
  const data = await apiJson<{ report: ContentReport }>(session, "/v1/reports", {
    method: "POST",
    body: input,
    fallbackError: CONSUMER_MESSAGES.saveFailed,
  });
  return data.report;
}

export async function searchPlaces(
  session: AuthSession,
  input: { query: string; regionCode?: string; category?: SpotCategory }
): Promise<PlaceSearchResponse> {
  return apiJson(session, "/v1/search/places", { method: "POST", body: input });
}

export async function fetchUpcomingEvents(
  session: AuthSession,
  input: { regionCode: string; query?: string }
): Promise<UpcomingEventsResponse> {
  const params = new URLSearchParams({ regionCode: input.regionCode });
  if (input.query?.trim()) params.set("query", input.query.trim());
  return apiJson(session, `/v1/events?${params.toString()}`);
}

export async function searchLocationPlaces(
  session: AuthSession,
  query: string,
  regionCode?: string
): Promise<LocationSearchResult[]> {
  if (query.trim().length < 2) return [];
  const params = new URLSearchParams({ q: query.trim() });
  if (regionCode) params.set("regionCode", regionCode);
  const data = await apiJson<{ places?: LocationSearchResult[] }>(
    session,
    `/v1/location/search?${params.toString()}`,
    { init: { cache: "no-store" } }
  );
  return data.places ?? [];
}

export async function estimateLocationRoute(
  session: AuthSession,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  mode?: string
): Promise<{ distanceKm: number; estimatedMinutes: number; etaLabel: string; basis: string }> {
  return apiJson(session, "/v1/location/route", {
    method: "POST",
    body: { from, to, ...(mode ? { mode } : {}) },
  });
}

export async function enrichPlace(
  session: AuthSession,
  input: { name: string; city?: string; regionCode?: string; kind?: "stay" | "restaurant" | "route" | "activity" }
): Promise<EnrichPlaceResponse> {
  return apiJson(session, "/v1/places/enrich", { method: "POST", body: input });
}
