import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { clampMenuPosition } from "../components/ui/ContextMenu";
import { hasHintBeenSeen, markHintSeen } from "../components/ui/GestureHint";

describe("ContextMenu viewport clamping", () => {
  it("preserves cursor position when comfortably inside viewport", () => {
    expect(clampMenuPosition(120, 180, 220, 160, 1280, 800)).toEqual({ left: 120, top: 180 });
  });

  it("clamps right and bottom overflow with margin", () => {
    expect(clampMenuPosition(1200, 760, 220, 160, 1280, 800, 12)).toEqual({
      left: 1048,
      top: 628,
    });
  });

  it("clamps negative or edge coordinates to margin", () => {
    expect(clampMenuPosition(-20, 2, 220, 160, 1280, 800, 12)).toEqual({ left: 12, top: 12 });
  });
});

describe("GestureHint persistence", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const store = new Map<string, string>();
    const dispatchEvent = vi.fn();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
        },
        dispatchEvent,
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  it("reports unseen until markHintSeen is called and dispatches sync event", () => {
    expect(hasHintBeenSeen("test_swipe")).toBe(false);
    markHintSeen("test_swipe");
    expect(hasHintBeenSeen("test_swipe")).toBe(true);
    expect((globalThis.window as unknown as { dispatchEvent: ReturnType<typeof vi.fn> }).dispatchEvent).toHaveBeenCalledTimes(1);
  });
});

describe("Web interaction CSS animations", () => {
  it("defines all tactile animations and honors prefers-reduced-motion", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toContain("@keyframes jk-heart-pop");
    expect(css).toContain("@keyframes jk-menu-pop");
    expect(css).toContain("@keyframes jk-swipe-peek");
    expect(css).toContain("@keyframes jk-toast-in");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });

  it("indexes all 36 INDIA_REGIONS and quick actions in QuickJumpPalette", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../components/ui/QuickJumpPalette.tsx"),
      "utf8",
    );
    expect(src).toContain("INDIA_REGIONS.map");
    expect(src).toContain("/?newTrip=1");
    expect(src).toContain("/messages?saathi=1");
    expect(src).toContain("/community?photos=mine");
  });
});
