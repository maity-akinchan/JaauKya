import { describe, expect, it } from "vitest";
import {
  activeHashQuery,
  applyReactionToggle,
  extractChatTags,
  nextChatTipIndex,
  parseEmbeddedLinks,
} from "./chat-helpers.js";

describe("chat helpers", () => {
  it("extracts built-in and custom #tags without duplicates", () => {
    expect(extractChatTags("Check #Stay and #SunrisePoint plus #stay")).toEqual([
      "Stay",
      "SunrisePoint",
    ]);
  });

  it("only returns an active #query while actively typing a hashtag", () => {
    expect(activeHashQuery("Let's plan #")).toBe("");
    expect(activeHashQuery("Check #St")).toBe("St");
    expect(activeHashQuery("Check #Stay tomorrow")).toBeNull();
    expect(activeHashQuery("No tag here")).toBeNull();
  });

  it("parses safe YouTube, map, and web HTTPS links and ignores unsafe schemes", () => {
    const links = parseEmbeddedLinks(
      "Watch https://youtu.be/dQw4w9WgXcQ and meet at https://maps.google.com/?q=Manali+Mall and javascript:alert(1)"
    );
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({ kind: "youtube", videoId: "dQw4w9WgXcQ" });
    expect(links[1]).toMatchObject({ kind: "map", label: "Manali Mall" });
  });

  it("toggles reactions and keeps thumbs up/down mutually exclusive", () => {
    let reactions = applyReactionToggle(undefined, "up", "u1");
    expect(reactions).toEqual({ up: ["u1"] });
    reactions = applyReactionToggle(reactions, "down", "u1");
    expect(reactions).toEqual({ down: ["u1"] });
    reactions = applyReactionToggle(reactions, "down", "u1");
    expect(reactions).toEqual({});
  });

  it("cycles chat tip indices cleanly", () => {
    expect(nextChatTipIndex(0)).toBe(1);
    expect(nextChatTipIndex(5)).toBe(0);
  });
});
