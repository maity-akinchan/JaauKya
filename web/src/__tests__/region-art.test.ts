import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INDIA_REGIONS } from "@jaaukya/shared";
import { RegionVectorArt } from "@/components/RegionVectorArt";

const illustrated = ["goa", "himachal-pradesh", "rajasthan", "west-bengal", "kerala", "meghalaya"];

describe("region artwork", () => {
  it.each(illustrated)("shows bundled art for %s on both clients", (slug) => {
    const region = INDIA_REGIONS.find((entry) => entry.slug === slug)!;
    const src = `/regions/${slug}.webp`;
    const html = renderToStaticMarkup(createElement(RegionVectorArt, { region }));
    expect(html).toContain(`src="${src}"`);
    expect(html).not.toContain("<svg");
    expect(existsSync(path.resolve(__dirname, "../../public" + src))).toBe(true);
    const androidAsset = `region_${slug.replaceAll("-", "_")}.webp`;
    expect(existsSync(path.resolve(__dirname, "../../../app/src/main/res/drawable-nodpi", androidAsset))).toBe(true);
  });

  it("shows vectors for an unillustrated region without requesting an image", () => {
    const region = INDIA_REGIONS.find((entry) => !illustrated.includes(entry.slug))!;
    const html = renderToStaticMarkup(createElement(RegionVectorArt, { region }));
    expect(html).toContain("<svg");
    expect(html).not.toContain("<img");
  });
});
