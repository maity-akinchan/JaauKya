import crypto from "node:crypto";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import {
  CreateSpotRequestSchema,
  INDIA_REGIONS,
  PREDEFINED_TRIP_TEMPLATES,
  RateSpotRequestSchema,
  SEEDED_SPOTS,
  SpotCategorySchema,
  SpotSchema,
  type Spot,
  type SpotCategory,
} from "@jaaukya/shared";
import { z } from "zod";
import { extractAuth, resolveEffectiveRoles } from "../lib/auth.js";
import {
  defaultRepo,
  type CommunityRepositoryPort,
  type MediaRepositoryPort,
  type ProfileRepositoryPort,
  type TripRepositoryPort,
} from "../lib/dynamo.js";
import {
  assertValidRegionCode,
  handleHttp,
  HttpError,
  jsonResponse,
  logStructured,
  parseJsonBody,
} from "../lib/http.js";
import { AwsLocationPlacesService, type LocationPlacesPort } from "../services/location.js";
import {
  AwsMediaStorageService,
  hydrateSpotPhotos,
  validateMediaIds,
  type MediaStoragePort,
} from "../services/media.js";
import {
  assertModerationApproved,
  AwsModerationService,
  type ModerationPort,
} from "../services/moderation.js";
import { enforceUserQuota } from "../lib/quota.js";

const RateSpotWithFallbackSchema = RateSpotRequestSchema.extend({
  spot: SpotSchema.optional(),
});

const HighlightSpotBodySchema = z.object({
  spot: SpotSchema.optional(),
});

export type SpotsHandlerRepo = CommunityRepositoryPort &
  Partial<Pick<TripRepositoryPort, "consumeUserQuota">> &
  MediaRepositoryPort &
  Partial<Pick<ProfileRepositoryPort, "getProfile">>;

function parseOptionalJson<T extends z.ZodTypeAny>(
  event: APIGatewayProxyEventV2,
  schema: T
): z.output<T> | null {
  if (!event.body || !event.body.trim()) return null;
  return parseJsonBody(event, schema);
}

export function createSpotsHandler(
  repo: SpotsHandlerRepo = defaultRepo(),
  moderation: ModerationPort = new AwsModerationService(),
  locationPlaces: LocationPlacesPort = new AwsLocationPlacesService(),
  mediaStorage: MediaStoragePort = new AwsMediaStorageService()
) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> =>
    handleHttp(event, async () => {
      const auth = await resolveEffectiveRoles(extractAuth(event), repo);
      const method = event.requestContext.http.method.toUpperCase();
      const path = event.rawPath;
      const regionCodeParam = event.pathParameters?.regionCode;
      const spotIdParam = event.pathParameters?.spotId;

      // GET /v1/regions
      if (method === "GET" && path === "/v1/regions") {
        const typeFilter = event.queryStringParameters?.type;
        const baseRegions =
          typeFilter === "state" || typeFilter === "ut"
            ? INDIA_REGIONS.filter((r) => r.type === typeFilter)
            : INDIA_REGIONS;
        const posterOverrides = repo.listRegionPosters ? await repo.listRegionPosters() : [];
        const posterByCode = new Map(posterOverrides.map((p) => [p.regionCode, p]));
        const regions = await Promise.all(
          baseRegions.map(async (r) => {
            const override = posterByCode.get(r.code);
            if (!override?.posterMediaId) return r;
            const mediaRec = await repo.getMediaRecord(override.posterMediaId);
            if (!mediaRec) return r;
            const customPosterUrl = await mediaStorage.presignGet({
              objectKey: mediaRec.objectKey,
            });
            return {
              ...r,
              customPosterMediaId: override.posterMediaId,
              customPosterUrl,
            };
          })
        );
        return jsonResponse(200, {
          regions,
          templates: PREDEFINED_TRIP_TEMPLATES,
          totalRegions: regions.length,
        });
      }

      // GET /v1/regions/{regionCode}/spots
      if (method === "GET" && regionCodeParam && path.endsWith("/spots")) {
        const region = assertValidRegionCode(regionCodeParam);
        const rawCategory = event.queryStringParameters?.category;
        let category: SpotCategory | undefined;
        if (rawCategory && rawCategory !== "all") {
          const parsedCat = SpotCategorySchema.safeParse(rawCategory);
          if (!parsedCat.success) {
            throw new HttpError(
              400,
              "INVALID_CATEGORY",
              `Invalid spot category: ${rawCategory}`,
              { allowed: SpotCategorySchema.options }
            );
          }
          category = parsedCat.data;
        }

        const discover = event.queryStringParameters?.discover === "true";
        const discoverQuery = event.queryStringParameters?.q?.trim() || region.capital;

        const [storedSpots, discoveredSpots] = await Promise.all([
          repo.listRegionSpots(region.code),
          discover
            ? locationPlaces.searchPlaces({
                query: discoverQuery,
                regionCode: region.code,
                category,
                limit: 8,
              })
            : Promise.resolve([]),
        ]);

        const byId = new Map<string, Spot>();
        const seededForRegion = SEEDED_SPOTS.filter(
          (s) => s.regionCode === region.code && (!category || s.category === category)
        );
        for (const s of seededForRegion) {
          byId.set(s.id, s);
        }
        // Stored DynamoDB records (including materialized seeded spots with updated ratings/highlights) win
        for (const s of storedSpots) {
          byId.set(s.id, s);
        }
        for (const s of discoveredSpots) {
          if (!byId.has(s.id)) {
            byId.set(s.id, s);
          }
        }

        const merged = [...byId.values()].filter(
          (s) =>
            (!category || s.category === category) &&
            (auth.isAdmin ||
              (s.moderationStatus ?? "active") === "active" ||
              (s.moderationStatus === "pending" && s.authorSub === auth.sub))
        );
        const highlightedSet = await repo.listUserHighlightedSpotIds(
          auth.sub,
          merged.map((s) => s.id)
        );

        const spots = await Promise.all(
          merged.map(async (spot) => {
            const hydrated = await hydrateSpotPhotos(spot, repo, mediaStorage);
            return {
              ...hydrated,
              highlightedByUser: highlightedSet.has(spot.id),
            };
          })
        );

        return jsonResponse(200, { region, spots });
      }

      // POST /v1/regions/{regionCode}/spots
      if (method === "POST" && regionCodeParam && path.endsWith("/spots")) {
        const region = assertValidRegionCode(regionCodeParam);
        const body = parseJsonBody(
          event,
          CreateSpotRequestSchema.extend({
            regionCode: z.string().optional(),
          })
        );
        if (body.regionCode && body.regionCode.trim().toUpperCase() !== region.code) {
          throw new HttpError(
            400,
            "REGION_MISMATCH",
            "Region code in body does not match path parameter."
          );
        }

        const moderationText = [body.name, body.city, body.address, body.summary, body.tags.join(" ")]
          .filter(Boolean)
          .join("\n");
        let moderationStatus: "active" | "pending" = "active";
        try {
          await enforceUserQuota(repo, auth.sub, "moderation");
          const decision = await moderation.moderateContent({ text: moderationText, context: "spot" });
          assertModerationApproved(decision);
          if (decision.status === "PENDING") moderationStatus = "pending";
        } catch (error) {
          if (error instanceof HttpError) throw error;
          if (process.env.MODERATION_FALLBACK_MODE !== "allow_deterministic") {
            moderationStatus = "pending";
            logStructured("WARN", "content_saved_pending_moderation", { contentType: "spot" });
          } else {
            logStructured("WARN", "moderation_llm_unavailable_deterministic_approved", { contentType: "spot" });
          }
        }

        const validMediaIds = await validateMediaIds(body.mediaIds, auth.sub, repo, "spot");
        const spot: Spot = {
          id: `spot-${crypto.randomUUID()}`,
          regionCode: region.code,
          name: body.name,
          category: body.category,
          city: body.city,
          address: body.address,
          summary: body.summary,
          source: "community",
          averageRating: 0,
          ratingCount: 0,
          ratingSum: 0,
          highlightCount: 0,
          highlightedByUser: false,
          tags: body.tags,
          mediaIds: validMediaIds,
          photoUrls: [],
          authorSub: auth.sub,
          authorName: auth.name,
          isCuratedStarter: false,
          moderationStatus,
          createdAt: new Date().toISOString(),
        };

        const saved = await repo.putSpot(spot);
        const hydrated = await hydrateSpotPhotos(saved, repo, mediaStorage);
        logStructured("INFO", "spot_created", {
          spotId: hydrated.id,
          regionCode: region.code,
          userSub: auth.sub,
        });
        return jsonResponse(201, { spot: hydrated });
      }

      // POST /v1/spots/{spotId}/rate
      if (method === "POST" && spotIdParam && path.endsWith("/rate")) {
        const body = parseJsonBody(event, RateSpotWithFallbackSchema);
        if (body.spot && body.spot.id !== spotIdParam) {
          throw new HttpError(
            400,
            "ID_MISMATCH",
            `Spot ID in body (${body.spot.id}) does not match path (${spotIdParam}).`
          );
        }
        if (body.note) {
          await enforceUserQuota(repo, auth.sub, "moderation");
          try {
            const decision = await moderation.moderateContent({ text: body.note, context: "comment" });
            assertModerationApproved(decision);
            if (decision.status === "PENDING") {
              throw new HttpError(503, "MODERATION_PENDING", "This note requires review before it can be used.");
            }
          } catch (error) {
            if (error instanceof HttpError) throw error;
            if (process.env.MODERATION_FALLBACK_MODE !== "allow_deterministic") {
              throw new HttpError(503, "MODERATION_UNAVAILABLE", "Please retry after moderation is available.");
            }
            logStructured("WARN", "moderation_llm_unavailable_deterministic_approved", { contentType: "spot_rating_note" });
          }
        }

        const existingSpot = await repo.getSpot(spotIdParam);
        if (existingSpot && !auth.isAdmin && (existingSpot.moderationStatus ?? "active") !== "active") {
          throw new HttpError(404, "SPOT_NOT_FOUND", `Spot unavailable: ${spotIdParam}`);
        }
        const updated = await repo.rateSpot({
          spotId: spotIdParam,
          userSub: auth.sub,
          rating: body.rating,
          fallbackSpot: body.spot,
        });
        const highlightedSet = await repo.listUserHighlightedSpotIds(auth.sub, [updated.id]);
        const hydrated = await hydrateSpotPhotos(updated, repo, mediaStorage);
        return jsonResponse(200, {
          spot: {
            ...hydrated,
            highlightedByUser: highlightedSet.has(updated.id),
          },
        });
      }

      // POST /v1/spots/{spotId}/highlight
      if (method === "POST" && spotIdParam && path.endsWith("/highlight")) {
        const body = parseOptionalJson(event, HighlightSpotBodySchema);
        if (body?.spot && body.spot.id !== spotIdParam) {
          throw new HttpError(
            400,
            "ID_MISMATCH",
            `Spot ID in body (${body.spot.id}) does not match path (${spotIdParam}).`
          );
        }
        const existingForHighlight = await repo.getSpot(spotIdParam);
        if (existingForHighlight && !auth.isAdmin && (existingForHighlight.moderationStatus ?? "active") !== "active") {
          throw new HttpError(404, "SPOT_NOT_FOUND", `Spot unavailable: ${spotIdParam}`);
        }
        const result = await repo.toggleSpotHighlight({
          spotId: spotIdParam,
          userSub: auth.sub,
          fallbackSpot: body?.spot,
        });
        const hydrated = await hydrateSpotPhotos(result.spot, repo, mediaStorage);
        return jsonResponse(200, {
          spot: hydrated,
          highlighted: result.highlighted,
        });
      }

      throw new HttpError(404, "NOT_FOUND", `Route not handled: ${method} ${path}`);
    });
}

export const handler = createSpotsHandler();
