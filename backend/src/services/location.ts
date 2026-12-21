import crypto from "node:crypto";
import { GeoPlacesClient, SearchNearbyCommand, SearchTextCommand, type SearchTextResultItem } from "@aws-sdk/client-geo-places";
import { CalculateRoutesCommand, GeoRoutesClient } from "@aws-sdk/client-geo-routes";
import {
  estimateRouteLeg,
  formatEtaLabel,
  getRegionByCode,
  INDIA_REGIONS,
  type GeoPoint,
  type RouteLegEstimate,
  type Spot,
  type SpotCategory,
} from "@jaaukya/shared";
import { logStructured } from "../lib/http.js";

export interface LocationRoutesPort {
  calculateRoute(input: {
    from: GeoPoint;
    to: GeoPoint;
    mode?: string;
  }): Promise<RouteLegEstimate>;
}

export interface LocationPlacesPort {
  nearby?(point: GeoPoint): Promise<Array<GeoPoint & { name: string }>>;
  searchPlaces(input: {
    query: string;
    regionCode?: string;
    category?: SpotCategory;
    limit?: number;
  }): Promise<Spot[]>;
}

const DEFAULT_INDIA_POSITION: [number, number] = [78.9629, 20.5937]; // [lng, lat]
const DEFAULT_TIMEOUT_MS = 4500;

function inferSpotCategory(item: SearchTextResultItem, fallback?: SpotCategory): SpotCategory {
  if (fallback) return fallback;
  const catText = (item.Categories ?? [])
    .map((c) => `${c.Id ?? ""} ${c.Name ?? ""}`.toLowerCase())
    .join(" ");

  if (/\b(hotel|lodging|resort|hostel|homestay|inn|guesthouse)\b/.test(catText)) return "hotel";
  if (/\b(cafe|coffee|bakery|tea)\b/.test(catText)) return "cafe";
  if (/\b(restaurant|dining|food|eatery|dhaba|bistro)\b/.test(catText)) return "restaurant";
  if (/\b(temple|shrine|monastery|mosque|church|gurudwara|spiritual|religious)\b/.test(catText)) {
    return "spiritual";
  }
  if (/\b(monument|museum|fort|palace|historic|heritage|castle|memorial)\b/.test(catText)) {
    return "monument";
  }
  if (/\b(park|garden|waterfall|lake|mountain|beach|forest|valley|nature|viewpoint|wildlife)\b/.test(catText)) {
    return "nature";
  }
  if (/\b(market|bazaar|shopping|mall|craft)\b/.test(catText)) return "market";
  return "other";
}

function inferRegionCode(item: SearchTextResultItem, requestedRegionCode?: string): string {
  if (requestedRegionCode) {
    const r = getRegionByCode(requestedRegionCode);
    if (r) return r.code;
  }
  const regionName = item.Address?.Region?.Name?.trim().toLowerCase();
  if (regionName) {
    const match = INDIA_REGIONS.find(
      (r) =>
        r.name.toLowerCase() === regionName ||
        regionName.includes(r.name.toLowerCase()) ||
        r.name.toLowerCase().includes(regionName)
    );
    if (match) return match.code;
  }
  return "IN-DL";
}

export function mapGeoPlaceItemToSpot(
  item: SearchTextResultItem,
  requestedRegionCode?: string,
  requestedCategory?: SpotCategory
): Spot | null {
  const title = item.Title?.trim();
  const placeId = item.PlaceId?.trim();
  if (!title || !placeId) return null;

  const regionCode = inferRegionCode(item, requestedRegionCode);
  const region = getRegionByCode(regionCode);
  const category = inferSpotCategory(item, requestedCategory);
  const city =
    item.Address?.Locality?.trim() ||
    item.Address?.District?.trim() ||
    item.Address?.SubRegion?.Name?.trim() ||
    region?.capital ||
    "India";
  const address = item.Address?.Label?.trim() || `${city}${region ? `, ${region.name}` : ""}`;
  const primaryCatName = item.Categories?.[0]?.Name?.trim();
  const summary = primaryCatName
    ? `${primaryCatName} in ${city}${region ? `, ${region.name}` : ""}.`
    : `Discovered place in ${city}${region ? `, ${region.name}` : ""}.`;

  const stableHash = crypto.createHash("sha256").update(placeId).digest("hex").slice(0, 16);
  const coordinates =
    item.Position && item.Position.length >= 2
      ? { lng: Number(item.Position[0]), lat: Number(item.Position[1]) }
      : undefined;

  const tags = (item.Categories ?? [])
    .map((c) => c.Name?.trim().toLowerCase().replace(/\s+/g, "-"))
    .filter((t): t is string => Boolean(t))
    .slice(0, 5);

  return {
    id: `loc-${stableHash}`,
    regionCode,
    name: title.slice(0, 120),
    category,
    city: city.slice(0, 80),
    address: address.slice(0, 240),
    summary: summary.slice(0, 600),
    source: "amazon-location",
    moderationStatus: "active",
    externalPlaceId: placeId,
    coordinates,
    averageRating: 0,
    ratingCount: 0,
    ratingSum: 0,
    highlightCount: 0,
    tags,
    mediaIds: [],
    photoUrls: [],
    isCuratedStarter: false,
    createdAt: new Date().toISOString(),
  };
}

export class AwsLocationPlacesService implements LocationPlacesPort {
  constructor(
    private readonly client: Pick<GeoPlacesClient, "send"> | null = new GeoPlacesClient({}),
    private readonly enabled: boolean = process.env.DISABLE_LOCATION_PLACES !== "true",
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS
  ) {}

  async nearby(point: GeoPoint) {
    if (!this.enabled || !this.client) return [];
    const result = await this.client.send(new SearchNearbyCommand({
      QueryPosition: [point.lng, point.lat], QueryRadius: 500, MaxResults: 15,
    }), { abortSignal: AbortSignal.timeout(this.timeoutMs) });
    return (result.ResultItems ?? []).flatMap(item => {
      const name = item.Title?.trim();
      if (!name || !item.Position || item.Position.length < 2) return [];
      const [lng, lat] = item.Position;
      return [{ name, lat, lng }];
    });
  }

  async searchPlaces(input: {
    query: string;
    regionCode?: string;
    category?: SpotCategory;
    limit?: number;
  }): Promise<Spot[]> {
    if (!this.enabled || !this.client || !input.query.trim()) {
      return [];
    }

    const region = input.regionCode ? getRegionByCode(input.regionCode) : undefined;
    const biasPosition: [number, number] = region
      ? [region.centroid.lng, region.centroid.lat]
      : DEFAULT_INDIA_POSITION;

    const queryLower = input.query.toLowerCase();
    const queryText =
      region && !queryLower.includes(region.name.toLowerCase()) && !queryLower.includes(region.capital.toLowerCase())
        ? `${input.query.trim()} ${region.name}`
        : input.query.trim();

    const maxResults = Math.min(Math.max(input.limit ?? 8, 1), 20);

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const command = new SearchTextCommand({
        QueryText: queryText,
        MaxResults: maxResults,
        BiasPosition: biasPosition,
        Filter: {
          IncludeCountries: ["IND"],
        },
        Language: "en",
      });

      const response = await Promise.race([
        this.client.send(command),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`geo_places timed out after ${this.timeoutMs}ms`)),
            this.timeoutMs
          );
        }),
      ]);

      return (response.ResultItems ?? [])
        .map((item) => mapGeoPlaceItemToSpot(item, region?.code, input.category))
        .filter((s): s is Spot => s !== null);
    } catch (err) {
      logStructured("WARN", "location_places_fallback", {
        regionCode: region?.code ?? null,
        reason: err instanceof Error ? err.message : String(err),
      });
      return [];
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

export class AwsLocationRoutesService implements LocationRoutesPort {
  constructor(
    private readonly client: Pick<GeoRoutesClient, "send"> | null = new GeoRoutesClient({}),
    private readonly enabled: boolean = process.env.DISABLE_LOCATION_ROUTES !== "true",
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS
  ) {}

  async calculateRoute(input: {
    from: GeoPoint;
    to: GeoPoint;
    mode?: string;
  }): Promise<RouteLegEstimate> {
    if (!this.enabled || !this.client) {
      return estimateRouteLeg(input.from, input.to, input.mode);
    }
    const modeLower = (input.mode ?? "").toLowerCase();
    const travelMode =
      modeLower === "walk" || modeLower === "pedestrian"
        ? "Pedestrian"
        : modeLower === "bike" || modeLower === "scooter"
          ? "Scooter"
          : "Car";

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const command = new CalculateRoutesCommand({
        Origin: [input.from.lng, input.from.lat],
        Destination: [input.to.lng, input.to.lat],
        TravelMode: travelMode,
      });
      const response = await Promise.race([
        this.client.send(command),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`geo_routes timed out after ${this.timeoutMs}ms`)),
            this.timeoutMs
          );
        }),
      ]);
      const summary = response.Routes?.[0]?.Summary;
      const distanceMeters = summary?.Distance;
      const durationSeconds = summary?.Duration;
      if (
        typeof distanceMeters === "number" &&
        typeof durationSeconds === "number" &&
        distanceMeters >= 0 &&
        durationSeconds >= 0
      ) {
        const distanceKm = Number((distanceMeters / 1000).toFixed(1));
        const estimatedMinutes = Math.max(distanceKm === 0 ? 0 : 1, Math.round(durationSeconds / 60));
        return {
          distanceKm,
          estimatedMinutes,
          etaLabel: formatEtaLabel(estimatedMinutes),
          basis: "location_route",
        };
      }
      return estimateRouteLeg(input.from, input.to, input.mode);
    } catch (err) {
      logStructured("WARN", "location_routes_fallback", {
        reason: err instanceof Error ? err.message : String(err),
      });
      return estimateRouteLeg(input.from, input.to, input.mode);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
