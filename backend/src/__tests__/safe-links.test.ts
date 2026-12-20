import { describe, expect, it } from "vitest";
import { validateProviderUrl, validateProviderUrls } from "../lib/safe-links.js";

describe("provider URL boundary", () => {
  it("allows only HTTPS URLs on the explicit hostname allow-list", () => {
    expect(validateProviderUrl("https://maps.google.com/?q=Shimla"))
      .toBe("https://maps.google.com/?q=Shimla");
    for (const unsafe of [
      "http://maps.google.com/",
      "javascript:alert(1)",
      "https://maps.google.com.evil.example/",
      "https://user:pass@maps.google.com/",
      "https://unlisted.example/",
      "https://maps.google.com:444/",
    ]) {
      expect(() => validateProviderUrl(unsafe)).toThrow();
    }
  });

  it("bounds link count and uses a caller-supplied host allow-list", () => {
    expect(validateProviderUrl("https://reviews.example/", ["reviews.example"]))
      .toBe("https://reviews.example/");
    expect(() => validateProviderUrls([
      "https://maps.google.com/",
      "https://maps.apple.com/",
      "https://www.openstreetmap.org/",
    ])).toThrow("Too many provider links");
  });
});
