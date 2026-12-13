import { describe, expect, it } from "vitest";
import {
	CLORINDA_CENTER,
	CLORINDA_MAX_BOUNDS,
	CLORINDA_PMTILES_EXTRACT_BBOX,
	DEFAULT_GLYPHS_URL,
	DEFAULT_SPRITE_BASE_URL,
	resolveMapConfig,
} from "@/features/map/map.config";

describe("map.config", () => {
	it("centers on Clorinda within CLORINDA_MAX_BOUNDS", () => {
		const [[minLon, minLat], [maxLon, maxLat]] = CLORINDA_MAX_BOUNDS;
		const [centerLon, centerLat] = CLORINDA_CENTER;

		expect(centerLon).toBeGreaterThan(minLon);
		expect(centerLon).toBeLessThan(maxLon);
		expect(centerLat).toBeGreaterThan(minLat);
		expect(centerLat).toBeLessThan(maxLat);
	});

	it("keeps CLORINDA_MAX_BOUNDS strictly inside CLORINDA_PMTILES_EXTRACT_BBOX", () => {
		const [[minLon, minLat], [maxLon, maxLat]] = CLORINDA_MAX_BOUNDS;
		const [extMinLon, extMinLat, extMaxLon, extMaxLat] =
			CLORINDA_PMTILES_EXTRACT_BBOX.split(",").map(Number);

		expect(extMinLon).toBeLessThan(minLon);
		expect(extMinLat).toBeLessThan(minLat);
		expect(extMaxLon).toBeGreaterThan(maxLon);
		expect(extMaxLat).toBeGreaterThan(maxLat);
	});

	it("includes Puerto Pilcomayo and Puente Remanso while excluding Villa Hayes", () => {
		const [[minLon, minLat], [maxLon, maxLat]] = CLORINDA_MAX_BOUNDS;
		const [extMinLon, extMinLat, extMaxLon, extMaxLat] =
			CLORINDA_PMTILES_EXTRACT_BBOX.split(",").map(Number);

		const isInside = (
			[lon, lat]: readonly [number, number],
			bounds: readonly [number, number, number, number],
		) => lon > bounds[0] && lat > bounds[1] && lon < bounds[2] && lat < bounds[3];

		const puertoPilcomayo: readonly [number, number] = [-57.6508, -25.3731];
		const puenteRemanso: readonly [number, number] = [-57.5462, -25.1845];
		const villaHayes: readonly [number, number] = [-57.5273, -25.093];

		expect(isInside(puertoPilcomayo, [minLon, minLat, maxLon, maxLat])).toBe(true);
		expect(isInside(puenteRemanso, [minLon, minLat, maxLon, maxLat])).toBe(true);
		expect(
			isInside(villaHayes, [extMinLon, extMinLat, extMaxLon, extMaxLat]),
		).toBe(false);
	});

	it("returns null pmtilesUrl when VITE_MAP_PMTILES_URL is missing or blank", () => {
		expect(resolveMapConfig({})).toEqual({
			pmtilesUrl: null,
			glyphsUrl: DEFAULT_GLYPHS_URL,
			spriteBaseUrl: DEFAULT_SPRITE_BASE_URL,
		});

		expect(resolveMapConfig({ VITE_MAP_PMTILES_URL: "   " }).pmtilesUrl).toBeNull();
		expect(
			resolveMapConfig({ VITE_MAP_PMTILES_URL: "pmtiles://" }).pmtilesUrl,
		).toBeNull();
	});

	it("normalizes pmtiles:// prefix and trailing slashes on env URLs", () => {
		const config = resolveMapConfig({
			VITE_MAP_PMTILES_URL: " pmtiles://https://cdn.example.com/clorinda.pmtiles ",
			VITE_MAP_GLYPHS_URL: "https://cdn.example.com/fonts/{fontstack}/{range}.pbf",
			VITE_MAP_SPRITE_BASE_URL: "https://cdn.example.com/sprites/v4/",
		});

		expect(config).toEqual({
			pmtilesUrl: "https://cdn.example.com/clorinda.pmtiles",
			glyphsUrl: "https://cdn.example.com/fonts/{fontstack}/{range}.pbf",
			spriteBaseUrl: "https://cdn.example.com/sprites/v4",
		});
	});
});
