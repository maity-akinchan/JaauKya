import { z } from "zod";

export const MAP_REVIEW_HOSTS = [
  "maps.google.com",
  "www.google.com",
  "maps.apple.com",
  "www.openstreetmap.org",
] as const;

export const ProviderUrlSchema = z.string().trim().min(1).max(2048).url();

export function validateProviderUrl(
  value: string,
  allowedHosts: readonly string[] = MAP_REVIEW_HOSTS
): string {
  const parsed = new URL(ProviderUrlSchema.parse(value));
  const hostname = parsed.hostname.toLowerCase();
  const hosts = new Set(allowedHosts.map((host) => host.toLowerCase()));
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    (parsed.port !== "" && parsed.port !== "443") ||
    !hosts.has(hostname)
  ) {
    throw new Error("URL must use HTTPS and an explicitly approved provider hostname.");
  }
  return parsed.toString();
}

export function validateProviderUrls(
  values: readonly string[],
  allowedHosts: readonly string[] = MAP_REVIEW_HOSTS,
  maxLinks = 2
): string[] {
  if (values.length > maxLinks) throw new Error("Too many provider links.");
  return values.map((value) => validateProviderUrl(value, allowedHosts));
}
