import { SignatureV4 } from "@smithy/signature-v4";
import { HttpRequest } from "@smithy/protocol-http";
import { Sha256 } from "@aws-crypto/sha256-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import type { Coordinate, SafetyRouteEstimate, SafetyRouteRequest } from "@jaaukya/shared";

export interface SafetyLocationService {
  estimateRoute(input: SafetyRouteRequest): Promise<SafetyRouteEstimate>;
  staticMap(points: Coordinate[]): Promise<{ imageBase64: string; contentType: string } | null>;
}

const position = (p: Coordinate): [number, number] => [p.longitude, p.latitude];
export function directDistanceMeters(a: Coordinate, b: Coordinate): number {
  const rad = Math.PI / 180;
  const lat = (b.latitude - a.latitude) * rad, lng = (b.longitude - a.longitude) * rad;
  const h = Math.sin(lat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(lng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h)))));
}

export class AwsSafetyLocationService implements SafetyLocationService {
  constructor(private readonly region = process.env.AWS_REGION ?? "ap-south-1") {}

  private async signedRequest(service: "geo-maps" | "geo-routes", method: "GET" | "POST", path: string, body?: string,
    query?: Record<string, string>): Promise<Response> {
    const hostname = (service === "geo-maps" ? "maps" : "routes") + ".geo." + this.region + ".amazonaws.com";
    const signer = new SignatureV4({
      credentials: fromNodeProviderChain(),
      service, region: this.region, sha256: Sha256,
    });
    const signed = await signer.sign(new HttpRequest({
      protocol: "https:", hostname, method, path, query,
      headers: { host: hostname, ...(body ? { "content-type": "application/json" } : {}) },
      body,
    }));
    const url = "https://" + hostname + path + (query ? "?" + new URLSearchParams(query).toString() : "");
    return fetch(url, { method, body, headers: signed.headers, signal: AbortSignal.timeout(6500), redirect: "error" });
  }

  async estimateRoute(input: SafetyRouteRequest): Promise<SafetyRouteEstimate> {
    try {
      const response = await this.signedRequest("geo-routes", "POST", "/v2/routes", JSON.stringify({
        Origin: position(input.origin),
        Destination: position(input.destination),
        TravelMode: input.travelMode,
        LegGeometryFormat: "Simple",
        LegAdditionalFeatures: ["Summary"],
        OptimizeRoutingFor: "FastestRoute",
      }));
      if (response.ok) {
        const data = await response.json() as { Routes?: { Summary?: { Distance?: number; Duration?: number } }[] };
        const summary = data.Routes?.[0]?.Summary;
        if (summary && typeof summary.Distance === "number" && typeof summary.Duration === "number" &&
          Number.isFinite(summary.Distance) && Number.isFinite(summary.Duration) &&
          summary.Distance >= 0 && summary.Duration >= 0) {
          return { distanceMeters: summary.Distance, durationSeconds: summary.Duration, source: "aws-location" };
        }
      }
    } catch {
      // Do not log coordinates or signed requests. Return a clearly labeled straight-line distance without invented ETA.
    }
    return { distanceMeters: directDistanceMeters(input.origin, input.destination), source: "straight-line" };
  }

  async staticMap(points: Coordinate[]): Promise<{ imageBase64: string; contentType: string } | null> {
    if (!points.length) return null;
    try {
      const positions = points.map(position);
      const first = positions[0];
      const distinct = positions.some(p => p[0] !== first[0] || p[1] !== first[1]);
      const coords = positions.flat().map(n => n.toFixed(6)).join(",");
      const overlay = JSON.stringify({
        type: "FeatureCollection",
        features: positions.map((p) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: p },
          properties: {},
        })),
      });
      const query: Record<string, string> = {
        style: "Standard", width: "640", height: "360", "scale-unit": "Kilometers", "geojson-overlay": overlay,
      };
      if (distinct) { query["bounded-positions"] = coords; query.padding = "24"; }
      else { query.center = first.map(n => n.toFixed(6)).join(","); query.zoom = "13"; }
      const response = await this.signedRequest("geo-maps", "GET", "/v2/static/map", undefined, query);
      if (!response.ok) return null;
      const contentType = (response.headers.get("content-type") ?? "").split(";")[0].toLowerCase();
      if (!["image/png", "image/jpeg"].includes(contentType)) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 1_000_000 || !bytes.length) return null;
      return { imageBase64: bytes.toString("base64"), contentType };
    } catch {
      // Display the client's coordinate overview instead; never disclose the map request to logs.
      return null;
    }
  }
}
