import { describe, expect, it, vi } from "vitest";
import { SENTINEL_AOI_BOUNDS } from "../../../../shared/sentinel";
import type { FetchFn } from "../../hydrometry/sources/types";
import {
	buildPlanetaryComputerRenderUrl,
	CLORINDA_TARGET_POINT,
	createPlanetaryComputerClient,
	geometryContainsPoint,
	PC_SENTINEL_2_EXPRESSION,
	PLANETARY_COMPUTER_IMAGE_HEIGHT,
	PLANETARY_COMPUTER_IMAGE_WIDTH,
	PLANETARY_COMPUTER_STAC_SEARCH_URL,
} from "./planetary-computer-client";
import { hasPngSignature } from "./types";

const FAKE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6]);

const POLY_COVERING_CLORINDA = {
	type: "Polygon" as const,
	coordinates: [
		[
			[-57.99, -25.41],
			[-57.2, -25.41],
			[-57.2, -24.41],
			[-57.99, -24.41],
			[-57.99, -25.41],
		],
	],
};

const POLY_SOUTH_ONLY = {
	type: "Polygon" as const,
	coordinates: [
		[
			[-58.0, -26.3],
			[-57.44, -26.3],
			[-57.44, -25.313],
			[-58.0, -25.313],
			[-58.0, -26.3],
		],
	],
};

const POLY_NORTHEAST_ONLY = {
	type: "Polygon" as const,
	coordinates: [
		[
			[-57.65, -25.25],
			[-55.18, -25.25],
			[-55.18, -23.64],
			[-57.65, -23.64],
			[-57.65, -25.25],
		],
	],
};

describe("planetary-computer-client", () => {
	it("checks point-in-polygon to exclude clipped granules", () => {
		expect(geometryContainsPoint(POLY_COVERING_CLORINDA, CLORINDA_TARGET_POINT)).toBe(
			true,
		);
		expect(geometryContainsPoint(POLY_SOUTH_ONLY, CLORINDA_TARGET_POINT)).toBe(false);
		expect(geometryContainsPoint(POLY_NORTHEAST_ONLY, CLORINDA_TARGET_POINT)).toBe(
			false,
		);
	});

	it("filters catalog scenes to those covering Clorinda, omits cloud query for S1, and deduplicates by date", async () => {
		const requestBodies: Array<Record<string, unknown>> = [];
		const fetchFn: FetchFn = vi.fn(async (input, init) => {
			if (String(input) === PLANETARY_COMPUTER_STAC_SEARCH_URL) {
				const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
				requestBodies.push(body);
				const collection = (body.collections as string[])[0];
				if (collection === "sentinel-2-l2a") {
					return new Response(
						JSON.stringify({
							features: [
								{
									id: "S2C_T21JVM_SOUTH",
									geometry: POLY_SOUTH_ONLY,
									properties: {
										datetime: "2026-12-16T13:57:51Z",
										"eo:cloud_cover": 5.1,
									},
								},
								{
									id: "S2C_T21JVN_CLEAR",
									geometry: POLY_COVERING_CLORINDA,
									properties: {
										datetime: "2026-12-13T13:47:31Z",
										"eo:cloud_cover": 0.4,
									},
								},
								{
									id: "S2C_T21JVN_CLOUDIER",
									geometry: POLY_COVERING_CLORINDA,
									properties: {
										datetime: "2026-12-13T13:48:00Z",
										"eo:cloud_cover": 14.0,
									},
								},
							],
						}),
						{ status: 200, headers: { "Content-Type": "application/json" } },
					);
				}
				return new Response(
					JSON.stringify({
						features: [
							{
								id: "S1C_091135_NE",
								geometry: POLY_NORTHEAST_ONLY,
								properties: { datetime: "2026-12-19T09:11:47Z" },
							},
							{
								id: "S1C_091200_FULL",
								geometry: POLY_COVERING_CLORINDA,
								properties: { datetime: "2026-12-19T09:12:12Z" },
							},
						],
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			return new Response(FAKE_PNG, {
				status: 200,
				headers: { "Content-Type": "image/png" },
			});
		});

		const client = createPlanetaryComputerClient({ fetchFn });
		const s2 = await client.searchCatalog("sentinel-2", {
			fromIso: "2026-10-22T00:00:00.000Z",
			toIso: "2026-12-21T00:00:00.000Z",
			bbox: [...SENTINEL_AOI_BOUNDS],
			maxCloudCoverPct: 35,
		});
		expect(s2).toEqual([
			{
				sceneId: "S2C_T21JVN_CLEAR",
				capturedAt: "2026-12-13T13:47:31.000Z",
				cloudCoverPct: 0.4,
			},
		]);

		const s1 = await client.searchCatalog("sentinel-1", {
			fromIso: "2026-10-22T00:00:00.000Z",
			toIso: "2026-12-21T00:00:00.000Z",
			bbox: [...SENTINEL_AOI_BOUNDS],
		});
		expect(s1).toEqual([
			{
				sceneId: "S1C_091200_FULL",
				capturedAt: "2026-12-19T09:12:12.000Z",
				cloudCoverPct: null,
			},
		]);

		expect(requestBodies[0].query).toEqual({ "eo:cloud_cover": { lte: 35 } });
		expect(requestBodies[1].query).toBeUndefined();

		const png = await client.renderWaterMaskPng("sentinel-1", {
			sceneId: "S1C_091200_FULL",
			capturedAt: "2026-12-19T09:12:12.000Z",
			bbox: [...SENTINEL_AOI_BOUNDS],
			width: PLANETARY_COMPUTER_IMAGE_WIDTH,
			height: PLANETARY_COMPUTER_IMAGE_HEIGHT,
		});
		expect(hasPngSignature(png)).toBe(true);
	});

	it("builds an EPSG:3857 TiTiler bbox URL with PB04 offset and SCL cloud mask for Sentinel-2", () => {
		const rawUrl = buildPlanetaryComputerRenderUrl("sentinel-2", {
			sceneId: "S2C_T21JVN_CLEAR",
			capturedAt: "2026-12-13T13:47:31.000Z",
			bbox: [...SENTINEL_AOI_BOUNDS],
			width: 1600,
			height: 1250,
		});
		const parsed = new URL(rawUrl);
		expect(parsed.pathname).toBe(
			"/api/data/v1/item/bbox/-57.86,-25.4,-57.52,-25.16/1600x1250.png",
		);
		expect(parsed.searchParams.get("collection")).toBe("sentinel-2-l2a");
		expect(parsed.searchParams.get("item")).toBe("S2C_T21JVN_CLEAR");
		expect(parsed.searchParams.get("coord_crs")).toBe("EPSG:4326");
		expect(parsed.searchParams.get("dst_crs")).toBe("EPSG:3857");
		expect(parsed.searchParams.get("asset_as_band")).toBe("true");
		expect(parsed.searchParams.get("expression")).toBe(PC_SENTINEL_2_EXPRESSION);
	});
});
