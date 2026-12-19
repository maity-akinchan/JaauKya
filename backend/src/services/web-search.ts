import type { ExternalSearchResult } from "@jaaukya/shared";
import { logStructured } from "../lib/http.js";

export type SearchApiProvider = "tavily" | "serper" | "brave";

export interface WebSearchResponse {
  configured: boolean;
  results: ExternalSearchResult[];
}

export interface WebSearchPort {
  searchWeb(input: { query: string; maxResults?: number }): Promise<WebSearchResponse>;
}

const DEFAULT_SEARCH_TIMEOUT_MS = 4500;

function normalizeProvider(raw: string | undefined): SearchApiProvider {
  const lower = (raw ?? "tavily").trim().toLowerCase();
  if (lower === "serper" || lower === "brave" || lower === "tavily") {
    return lower;
  }
  return "tavily";
}

export class ConfigurableWebSearchService implements WebSearchPort {
  private readonly apiKey: string;
  private readonly provider: SearchApiProvider;

  constructor(
    apiKey: string = process.env.SEARCH_API_KEY ?? "",
    provider: string = process.env.SEARCH_API_PROVIDER ?? "tavily",
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timeoutMs: number = DEFAULT_SEARCH_TIMEOUT_MS
  ) {
    this.apiKey = apiKey.trim();
    this.provider = normalizeProvider(provider);
  }

  async searchWeb(input: { query: string; maxResults?: number }): Promise<WebSearchResponse> {
    if (!this.apiKey) {
      return { configured: false, results: [] };
    }
    const query = input.query.trim();
    if (!query) {
      return { configured: true, results: [] };
    }

    const maxResults = Math.min(Math.max(input.maxResults ?? 5, 1), 10);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      let results: ExternalSearchResult[] = [];
      if (this.provider === "tavily") {
        const res = await this.fetchFn("https://api.tavily.com/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            api_key: this.apiKey,
            query,
            max_results: maxResults,
            search_depth: "basic",
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
        const json = (await res.json()) as {
          results?: Array<{ title?: string; content?: string; snippet?: string; url?: string }>;
        };
        results = (json.results ?? [])
          .filter((r) => r.title && r.url)
          .map((r) => ({
            title: String(r.title).slice(0, 140),
            snippet: String(r.content ?? r.snippet ?? "").slice(0, 400),
            url: String(r.url),
          }));
      } else if (this.provider === "serper") {
        const res = await this.fetchFn("https://google.serper.dev/search", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": this.apiKey,
          },
          body: JSON.stringify({ q: query, gl: "in", num: maxResults }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Serper HTTP ${res.status}`);
        const json = (await res.json()) as {
          organic?: Array<{ title?: string; snippet?: string; link?: string }>;
        };
        results = (json.organic ?? [])
          .filter((r) => r.title && r.link)
          .map((r) => ({
            title: String(r.title).slice(0, 140),
            snippet: String(r.snippet ?? "").slice(0, 400),
            url: String(r.link),
          }));
      } else if (this.provider === "brave") {
        const url = new URL("https://api.search.brave.com/res/v1/web/search");
        url.searchParams.set("q", query);
        url.searchParams.set("count", String(maxResults));
        url.searchParams.set("country", "in");
        const res = await this.fetchFn(url.toString(), {
          method: "GET",
          headers: {
            accept: "application/json",
            "x-subscription-token": this.apiKey,
          },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Brave HTTP ${res.status}`);
        const json = (await res.json()) as {
          web?: {
            results?: Array<{ title?: string; description?: string; url?: string }>;
          };
        };
        results = (json.web?.results ?? [])
          .filter((r) => r.title && r.url)
          .map((r) => ({
            title: String(r.title).slice(0, 140),
            snippet: String(r.description ?? "").slice(0, 400),
            url: String(r.url),
          }));
      }

      return { configured: true, results: results.slice(0, maxResults) };
    } catch (err) {
      logStructured("WARN", "web_search_fallback", {
        provider: this.provider,
        reason: err instanceof Error ? err.message : String(err),
      });
      return { configured: true, results: [] };
    } finally {
      clearTimeout(timer);
    }
  }
}
