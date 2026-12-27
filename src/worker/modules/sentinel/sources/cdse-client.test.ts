import { describe, expect, it, vi } from "vitest";
import { SENTINEL_AOI_BOUNDS } from "../../../../shared/sentinel";
import type { FetchFn } from "../../hydrometry/sources/types";
import {
	CDSE_CATALOG_SEARCH_URL,
	CDSE_PROCESS_URL,
	CDSE_TOKEN_URL,
	createCdseClient,
	hasPngSignature,
} from "./cdse-client";
import { boundsToWebMercatorBbox } from "./cdse-evalscripts";

const FAKE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe("cdse-client", () => {
	it("projects WGS84 bounds to EPSG:3857 meters", () => {
		const [minX, minY, maxX, maxY] = boundsToWebMercatorBbox(SENTINEL_AOI_BOUNDS);
		expect(minX).toBeLessThan(maxX);
		expect(minY).toBeLessThan(maxY);
		expect(Math.abs(minX)).toBeGreaterThan(6_000_000);
		expect(minY).toBeLessThan(-2_800_000);
	});

	it("caches OAuth tokens, filters S2 cloud cover, omits cloud filter for S1, and deduplicates same-day granules", async () => {
		const calls: Array<{ url: string; body: string }> = [];
		const fetchFn: FetchFn = vi.fn(async (input, init) => {
			const url = String(input);
			const body = typeof init?.body === "string" ? init.body : "";
			calls.push({ url, body });

			if (url === CDSE_TOKEN_URL) {
				return new Response(
					JSON.stringify({ access_token: "tok-123", expires_in: 600 }),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			if (url === CDSE_CATALOG_SEARCH_URL) {
				const parsed = JSON.parse(body) as { collections: string[] };
				if (parsed.collections[0] === "sentinel-2-l2a") {
					return new Response(
						JSON.stringify({
							features: [
								{
									id: "S2_A",
									properties: {
										datetime: "2026-12-19T13:51:11Z",
										"eo:cloud_cover": 22.4,
									},
								},
								{
									id: "S2_B",
									properties: {
										datetime: "2026-12-19T13:51:25Z",
										"eo:cloud_cover": 8.2,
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
								id: "S1_A",
								properties: { datetime: "2026-12-20T09:10:00Z" },
							},
						],
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			if (url === CDSE_PROCESS_URL) {
				return new Response(FAKE_PNG, {
					status: 200,
					headers: { "Content-Type": "image/png" },
				});
			}
			return new Response("unexpected", { status: 404 });
		});

		const client = createCdseClient({
			clientId: "cid",
			clientSecret: "csec",
			fetchFn,
			now: () => new Date("2026-12-21T12:00:00.000Z"),
		});

		const s2Scenes = await client.searchCatalog("sentinel-2", {
			fromIso: "2026-10-22T12:00:00.000Z",
			toIso: "2026-12-21T12:00:00.000Z",
			bbox: [...SENTINEL_AOI_BOUNDS],
			maxCloudCoverPct: 35,
		});
		expect(s2Scenes).toEqual([
			{
				sceneId: "S2_B",
				capturedAt: "2026-12-19T13:51:25.000Z",
				cloudCoverPct: 8.2,
			},
		]);

		const s1Scenes = await client.searchCatalog("sentinel-1", {
			fromIso: "2026-10-22T12:00:00.000Z",
			toIso: "2026-12-21T12:00:00.000Z",
			bbox: [...SENTINEL_AOI_BOUNDS],
		});
		expect(s1Scenes).toEqual([
			{
				sceneId: "S1_A",
				capturedAt: "2026-12-20T09:10:00.000Z",
				cloudCoverPct: null,
			},
		]);

		const s2Payload = JSON.parse(calls[1].body) as Record<string, unknown>;
		const s1Payload = JSON.parse(calls[2].body) as Record<string, unknown>;
		expect(s2Payload.filter).toBe("eo:cloud_cover <= 35");
		expect(s1Payload.filter).toBeUndefined();
		expect(s1Payload["filter-lang"]).toBeUndefined();

		const png = await client.renderWaterMaskPng("sentinel-1", {
			sceneId: "S1_A",
			capturedAt: "2026-12-20T09:10:00.000Z",
			bbox: [...SENTINEL_AOI_BOUNDS],
			width: 2400,
			height: 1876,
		});
		expect(hasPngSignature(png)).toBe(true);

		const tokenCalls = calls.filter((c) => c.url === CDSE_TOKEN_URL);
		expect(tokenCalls).toHaveLength(1);
	});

	it("rejects non-PNG process responses", async () => {
		const fetchFn: FetchFn = vi.fn(async (input) => {
			if (String(input) === CDSE_TOKEN_URL) {
				return new Response(
					JSON.stringify({ access_token: "tok", expires_in: 600 }),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			}
			return new Response("not-a-png", {
				status: 200,
				headers: { "Content-Type": "image/png" },
			});
		});

		const client = createCdseClient({
			clientId: "cid",
			clientSecret: "csec",
			fetchFn,
		});

		await expect(
			client.renderWaterMaskPng("sentinel-2", {
				sceneId: "S2_ERR",
				capturedAt: "2026-12-20T13:00:00.000Z",
				bbox: [...SENTINEL_AOI_BOUNDS],
				width: 2400,
				height: 1876,
			}),
		).rejects.toThrow(/invalid PNG/i);
	});
});
