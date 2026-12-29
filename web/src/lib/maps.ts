export function buildGoogleMapsUrl(
  target:
    | { lat: number; lng: number }
    | { query: string }
): string {
  if ("query" in target) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(target.query)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${target.lat},${target.lng}`;
}
