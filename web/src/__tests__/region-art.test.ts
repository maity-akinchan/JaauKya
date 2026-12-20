import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INDIA_REGIONS } from "@jaaukya/shared";
import { RegionVectorArt } from "@/components/RegionVectorArt";

const illustrated = INDIA_REGIONS.map((region) => region.slug);

describe("region artwork", () => {
  it.each(illustrated)("shows bundled art for %s on both clients", (slug) => {
    const region = INDIA_REGIONS.find((entry) => entry.slug === slug)!;
    const src = `/regions/${slug}.webp`;
    const html = renderToStaticMarkup(createElement(RegionVectorArt, { region }));
    expect(html).toContain(`src="${src}"`);
    expect(html).not.toContain("<svg");
    expect(html).toContain(`/regions/${slug}-thumb.webp 384w`);
    expect(existsSync(path.resolve(__dirname, `../../public/regions/${slug}-thumb.webp`))).toBe(true);
    const banner = renderToStaticMarkup(createElement(RegionVectorArt, { region, variant: "banner" }));
    expect(banner).not.toContain("-thumb.webp");
    expect(existsSync(path.resolve(__dirname, "../../public" + src))).toBe(true);
    const androidAsset = `region_${slug.replaceAll("-", "_")}.webp`;
    const drawables = path.resolve(__dirname, "../../../app/src/main/res/drawable-nodpi");
    expect(existsSync(path.join(drawables, androidAsset))).toBe(true);
    expect(existsSync(path.join(drawables, androidAsset.replace(".webp", "_thumb.webp")))).toBe(true);
  });

  it("shows vectors for an unillustrated region without requesting an image", () => {
    const region = { ...INDIA_REGIONS[0], slug: "future-region" };
    const html = renderToStaticMarkup(createElement(RegionVectorArt, { region }));
    expect(html).toContain("<svg");
    expect(html).not.toContain("<img");
  });
});
