import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { presentThread } from "../services/gallery.js";
import {
  EnrichPlaceRequestSchema,
  PlaceSearchRequestSchema,
  searchSeedsLocally,
  SEEDED_UPCOMING_EVENTS,
  type CommunityThread,
  type EnrichPlaceResponse,
  type IndiaRegion,
  type PlaceSearchResponse,
  type Spot,
  type UpcomingEvent,
  type UpcomingEventsResponse,
} from "@jaaukya/shared";
import { z } from "zod";
import { requireActiveAuth } from "../lib/auth.js";
import {
  defaultRepo,
  type CommunityRepositoryPort,
  type MediaRepositoryPort,
  type ProfileRepositoryPort,
  type TripRepositoryPort,
} from "../lib/dynamo.js";
import { assertValidRegionCode, handleHttp, HttpError, jsonResponse, parseJsonBody } from "../lib/http.js";
import { AwsAiSynthesisService, type AiSynthesisPort } from "../services/ai-synthesis.js";
import {
  AwsLocationPlacesService,
  AwsLocationRoutesService,
  type LocationPlacesPort,
  type LocationRoutesPort,
} from "../services/location.js";
import {
  AwsMediaStorageService,
  hydrateSpotPhotos,
  hydrateThreadPhotos,
  type MediaStoragePort,
} from "../services/media.js";
import { ConfigurableWebSearchService, type WebSearchPort } from "../services/web-search.js";
import { enforceUserQuota } from "../lib/quota.js";

export type SearchHandlerRepo = CommunityRepositoryPort &
  MediaRepositoryPort &
  Partial<Pick<TripRepositoryPort, "consumeUserQuota">> &
  Partial<Pick<ProfileRepositoryPort, "getProfile">>;

function matchesQueryTokens(haystack: string, query: string): boolean {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return true;
  const lower = haystack.toLowerCase();
  return tokens.some((t) => lower.includes(t));
}

function mapExternalResultToEvent(
  result: { title: string; snippet: string; url: string },
  region: IndiaRegion
): UpcomingEvent {
  const id = `web-evt-${crypto.createHash("sha256").update(result.url).digest("hex").slice(0, 12)}`;
  const combined = `${result.title} ${result.snippet}`.toLowerCase();
  let category: UpcomingEvent["category"] = "cultural";
  if (/\b(music|concert|folk|jazz)\b/.test(combined)) category = "music";
  else if (/\b(food|culinary|taste|cuisine)\b/.test(combined)) category = "food";
  else if (/\b(fair|mela|market|craft)\b/.test(combined)) category = "fair";
  else if (/\b(exhibition|art|museum|gallery)\b/.test(combined)) category = "exhibition";
  else if (/\b(festival|utsav|celebration|carnival)\b/.test(combined)) category = "festival";

  return {
    id,
    regionCode: region.code,
    title: result.title.slice(0, 140),
    dateLabel: `Seasonal · ${region.bestMonths}`,
    venue: region.capital,
    category,
    summary: (result.snippet || `Seasonal event in ${region.name}.`).slice(0, 400),
    sourceType: "web_search",
    sourceUrl: result.url,
  };
}

export function createSearchHandler(
  repo: SearchHandlerRepo = defaultRepo(),
  locationPlaces: LocationPlacesPort = new AwsLocationPlacesService(),
  webSearch: WebSearchPort = new ConfigurableWebSearchService(),
  aiSynthesis: AiSynthesisPort = new AwsAiSynthesisService(),
  mediaStorage: MediaStoragePort = new AwsMediaStorageService(),
  locationRoutes: LocationRoutesPort = new AwsLocationRoutesService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await requireActiveAuth(event, repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;

      if (method === "POST" && path === "/v1/location/nearby") {
        const point = parseJsonBody(event, z.object({
          lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
        }).strict());
        await enforceUserQuota(repo, auth.sub, "search");
        return jsonResponse(200, { places: await locationPlaces.nearby?.(point) ?? [] });
      }

      // GET /v1/location/search?q=... — AWS Location Service place lookup with coordinates
      if (method === "GET" && path === "/v1/location/search") {
        const q = (event.queryStringParameters?.q ?? "").trim();
        if (q.length < 2) return jsonResponse(200, { places: [] });
        const regionParam = event.queryStringParameters?.regionCode;
        const region = regionParam ? assertValidRegionCode(regionParam) : undefined;
        await enforceUserQuota(repo, auth.sub, "search");
        const spots = await locationPlaces.searchPlaces({
          query: q,
          regionCode: region?.code,
          limit: 6,
        });
        return jsonResponse(200, {
          places: spots
            .filter((s) => s.coordinates)
            .map((s) => ({
              placeId: s.externalPlaceId ?? s.id,
              name: s.name,
              city: s.city,
              address: s.address,
              latitude: s.coordinates!.lat,
              longitude: s.coordinates!.lng,
              mapUrl: `https://maps.google.com/?q=${s.coordinates!.lat.toFixed(5)},${s.coordinates!.lng.toFixed(5)}`,
              category: s.category,
            })),
        });
      }

      // POST /v1/location/route — Distance & ETA estimate between two coordinates
      if (method === "POST" && path === "/v1/location/route") {
        const RouteReq = z.object({
          from: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
          to: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
          mode: z.string().max(24).optional(),
        }).strict();
        const body = parseJsonBody(event, RouteReq);
        return jsonResponse(200, await locationRoutes.calculateRoute(body));
      }

      // POST /v1/places/enrich — Cached Location + Public Web Reviews + AI summary for custom stays/restaurants
      if (method === "POST" && path === "/v1/places/enrich") {
        const body = parseJsonBody(event, EnrichPlaceRequestSchema);
        const region = body.regionCode ? assertValidRegionCode(body.regionCode) : undefined;
        const normalizedKey = `${body.name.toLowerCase().trim()}|${body.city.toLowerCase().trim()}|${region?.code ?? ""}`;
        const cacheKey = crypto.createHash("sha256").update(normalizedKey).digest("hex").slice(0, 24);

        if (repo.getCachedPlaceEnrichment) {
          const cached = await repo.getCachedPlaceEnrichment(cacheKey);
          if (cached) {
            return jsonResponse(200, {
              ...cached,
              sourcesUsed: { ...cached.sourcesUsed, cached: true },
            });
          }
        }

        const queryText = [body.name, body.city, region?.name].filter(Boolean).join(" ");
        const [geoSpots, webRes] = await Promise.all([
          region
            ? locationPlaces.searchPlaces({
                regionCode: region.code,
                query: queryText,
                limit: 2,
              })
            : Promise.resolve([]),
          webSearch.searchWeb({
            query: `${queryText} reviews`,
            maxResults: 4,
          }),
        ]);

        const topGeo = geoSpots[0];
        const coords = topGeo?.coordinates;
        const mapUrl = coords
          ? `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`
          : undefined;

        const aiHelper =
          aiSynthesis instanceof AwsAiSynthesisService
            ? await aiSynthesis.synthesizePlaceReviews({
                name: body.name,
                city: body.city || topGeo?.city || region?.capital || "",
                externalReviews: webRes.results,
                locationAddress: topGeo?.address,
              })
            : {
                summary:
                  webRes.results.length > 0
                    ? `Found ${webRes.results.length} public review links for ${body.name}.`
                    : `Shortlisted ${body.name}. Add your quote or review link for the group.`,
                usedAi: false,
              };

        const payload: EnrichPlaceResponse = {
          name: body.name,
          city: body.city || topGeo?.city || region?.capital || "",
          mapUrl,
          coordinates: coords,
          externalReviews: webRes.results,
          aiSummary: aiHelper.summary,
          sourcesUsed: {
            locationPlaces: Boolean(topGeo),
            webSearch: webRes.configured && webRes.results.length > 0,
            aiSynthesis: aiHelper.usedAi,
            cached: false,
          },
        };

        if (repo.putCachedPlaceEnrichment) {
          await repo.putCachedPlaceEnrichment(cacheKey, payload);
        }
        return jsonResponse(200, payload);
      }

      // POST /v1/search/places
      if (method === "POST" && path === "/v1/search/places") {
        const body = parseJsonBody(event, PlaceSearchRequestSchema);
        const region = body.regionCode ? assertValidRegionCode(body.regionCode) : undefined;
        await enforceUserQuota(repo, auth.sub, "search");

        const seedMatches = searchSeedsLocally({
          query: body.query,
          regionCode: region?.code,
          category: body.category,
        });

        const webQuery = region
          ? `${body.query} ${region.name} India travel`
          : `${body.query} India travel`;

        const [storedSpots, storedThreads, locationSpots, webRes] = await Promise.all([
          region ? repo.listRegionSpots(region.code) : repo.listCatalogEntries?.() ?? Promise.resolve([]),
          region ? repo.listRegionThreads(region.code) : Promise.resolve([]),
          locationPlaces.searchPlaces({
            query: body.query,
            regionCode: region?.code,
            category: body.category,
            limit: 8,
          }),
          webSearch.searchWeb({ query: webQuery, maxResults: 5 }),
        ]);

        const spotMap = new Map<string, Spot>();
        for (const s of seedMatches.spots) {
          spotMap.set(s.id, s);
        }
        for (const s of storedSpots) {
          spotMap.delete(s.id);
          if (body.category && s.category !== body.category) continue;
          if (matchesQueryTokens(`${s.name} ${s.city} ${s.summary} ${s.tags.join(" ")}`, body.query)) {
            spotMap.set(s.id, s);
          }
        }
        for (const s of locationSpots) {
          if (!spotMap.has(s.id)) {
            spotMap.set(s.id, s);
          }
        }

        const threadMap = new Map<string, CommunityThread>();
        for (const t of seedMatches.communityMentions) {
          threadMap.set(t.id, t);
        }
        for (const t of storedThreads) {
          if (matchesQueryTokens(`${t.title} ${t.body} ${t.tags.join(" ")}`, body.query)) {
            threadMap.set(t.id, t);
          }
        }

        const rawSpots = [...spotMap.values()]
          .filter((s) => auth.isAdmin || (s.moderationStatus ?? "active") === "active")
          .slice(0, 20);
        const rawThreads = [...threadMap.values()]
          .filter(t => (t.visibility ?? "public") === "public" && (t.moderationStatus ?? "active") === "active")
          .map(presentThread)
          .slice(0, 12);

        const highlightedIds = await repo.listUserHighlightedSpotIds(
          auth.sub,
          rawSpots.map((s) => s.id)
        );
        const [spots, communityMentions] = await Promise.all([
          Promise.all(
            rawSpots.map(async (s) => ({
              ...(await hydrateSpotPhotos(s, repo, mediaStorage)),
              highlightedByUser: highlightedIds.has(s.id),
            }))
          ),
          Promise.all(rawThreads.map((t) => hydrateThreadPhotos(t, repo, mediaStorage))),
        ]);

        const synthesis = await aiSynthesis.synthesizePlacesAndEvents({
          mode: "places",
          query: body.query,
          region,
          spots,
          communityMentions,
          externalResults: webRes.results,
        });

        const response: PlaceSearchResponse = {
          query: body.query,
          regionCode: region?.code,
          aiOverview: synthesis.aiOverview,
          spots,
          communityMentions,
          externalResults: webRes.results,
          sourcesUsed: {
            community:
              communityMentions.length > 0 ||
              spots.some((s) => s.source === "community" || s.source === "curated"),
            locationPlaces: locationSpots.length > 0,
            webSearch: webRes.configured && webRes.results.length > 0,
            aiSynthesis: synthesis.usedAi,
          },
          ...(!webRes.configured
            ? {
                searchNotice:
                  "Showing curated spots, community discussions, and regional place matches.",
              }
            : {}),
        };

        return jsonResponse(200, response);
      }

      // GET /v1/events
      if (method === "GET" && path === "/v1/events") {
        const regionCodeParam = event.queryStringParameters?.regionCode;
        const region =
          regionCodeParam !== undefined
            ? assertValidRegionCode(regionCodeParam)
            : assertValidRegionCode("IN-DL");
        const query = (event.queryStringParameters?.query ?? event.queryStringParameters?.q ?? "").trim();
        await enforceUserQuota(repo, auth.sub, "search");

        const seedResult = searchSeedsLocally({
          query,
          regionCode: region.code,
        });
        const curatedEvents =
          seedResult.events.length > 0
            ? seedResult.events
            : query
              ? []
              : SEEDED_UPCOMING_EVENTS.filter((e) => e.regionCode === region.code);

        const webQuery = query
          ? `${query} ${region.name} India festivals cultural events`
          : `upcoming cultural festivals fairs events in ${region.name} India`;
        const webRes = await webSearch.searchWeb({ query: webQuery, maxResults: 5 });

        const webEvents = webRes.results.map((r) => mapExternalResultToEvent(r, region));
        const events: UpcomingEvent[] = [...webEvents, ...curatedEvents];

        const synthesis = await aiSynthesis.synthesizePlacesAndEvents({
          mode: "events",
          query: query || undefined,
          region,
          events,
          externalResults: webRes.results,
        });

        const response: UpcomingEventsResponse = {
          regionCode: region.code,
          regionName: region.name,
          aiOverview: synthesis.aiOverview,
          events,
          externalSearchConfigured: webRes.configured,
          ...(!webRes.configured
            ? {
                notice:
                  "Showing curated seasonal and cultural events. Live web updates are currently unavailable.",
              }
            : {}),
        };

        return jsonResponse(200, response);
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createSearchHandler();
