import { describe, expect, it, vi } from "vitest";
import {
	BASEMAP_ATTRIBUTION,
	BASEMAP_SOURCE_ID,
	buildBasemapStyle,
	findFirstLabelLayerId,
	resolveBasemapFlavor,
} from "@/features/map/basemap-style";
import {
	DEFAULT_GLYPHS_URL,
	DEFAULT_SPRITE_BASE_URL,
} from "@/features/map/map.config";

describe("basemap-style", () => {
	it("resolves basemap flavor from explicit and system themes", () => {
		expect(resolveBasemapFlavor("light")).toBe("light");
		expect(resolveBasemapFlavor("dark")).toBe("dark");

		const originalMatchMedia = window.matchMedia;
		window.matchMedia = vi.fn().mockReturnValue({ matches: true });
		expect(resolveBasemapFlavor("system")).toBe("dark");

		window.matchMedia = vi.fn().mockReturnValue({ matches: false });
		expect(resolveBasemapFlavor("system")).toBe("light");
		window.matchMedia = originalMatchMedia;
	});

	it("builds Protomaps MapLibre style with pmtiles:// source and Spanish labels", () => {
		const style = buildBasemapStyle({
			pmtilesUrl: "https://tiles.example.com/clorinda.pmtiles",
			flavor: "dark",
			glyphsUrl: DEFAULT_GLYPHS_URL,
			spriteBaseUrl: `${DEFAULT_SPRITE_BASE_URL}/`,
		});

		expect(style.version).toBe(8);
		expect(style.glyphs).toBe(DEFAULT_GLYPHS_URL);
		expect(style.sprite).toBe(`${DEFAULT_SPRITE_BASE_URL}/dark`);
		expect(style.sources?.[BASEMAP_SOURCE_ID]).toEqual({
			type: "vector",
			url: "pmtiles://https://tiles.example.com/clorinda.pmtiles",
			attribution: BASEMAP_ATTRIBUTION,
		});
		expect(style.layers.length).toBeGreaterThan(10);
		expect(findFirstLabelLayerId(style.layers)).toBeTruthy();
	});
});
