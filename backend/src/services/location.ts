import crypto from "node:crypto";
import { GeoPlacesClient, SearchTextCommand, type SearchTextResultItem } from "@aws-sdk/client-geo-places";
import { getRegionByCode, INDIA_REGIONS, type Spot, type SpotCategory } from "@jaaukya/shared";
import { logStructured } from "../lib/http.js";

export interface LocationPlacesPort {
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
