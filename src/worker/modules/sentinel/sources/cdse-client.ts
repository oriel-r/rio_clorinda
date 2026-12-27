import { z } from "zod";
import {
	SENTINEL_IMAGE_HEIGHT,
	SENTINEL_IMAGE_WIDTH,
	SENTINEL_MAX_CLOUD_COVER_PCT,
	type SentinelSensor,
} from "../../../../shared/sentinel";
import type { FetchFn } from "../../hydrometry/sources/types";
import {
	boundsToWebMercatorBbox,
	SENTINEL_1_WATER_EVALSCRIPT,
	SENTINEL_2_WATER_EVALSCRIPT,
} from "./cdse-evalscripts";
import {
	deduplicateScenesByUtcDate,
	hasPngSignature,
	type SentinelCatalogScene,
	type SentinelCatalogSearchOptions,
	type SentinelProviderClient,
	type SentinelRenderOptions,
} from "./types";

export { hasPngSignature };

export const CDSE_TOKEN_URL =
	"https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token";
export const CDSE_CATALOG_SEARCH_URL =
	"https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search";
export const CDSE_PROCESS_URL =
	"https://sh.dataspace.copernicus.eu/api/v1/process";

const EPSG_3857_CRS = "http://www.opengis.net/def/crs/EPSG/0/3857";
const DEFAULT_TIMEOUT_MS = 25_000;
const TOKEN_SAFETY_MARGIN_MS = 60_000;
const MOSAIC_HALF_WINDOW_MS = 12 * 60 * 60 * 1000;

const tokenResponseSchema = z.object({
	access_token: z.string().min(1),
	expires_in: z.number().positive(),
});

const stacFeatureSchema = z.object({
	id: z.string().min(1),
	properties: z.object({
		datetime: z.iso.datetime(),
		"eo:cloud_cover": z.number().min(0).max(100).optional(),
	}),
});

const stacSearchResponseSchema = z.object({
	features: z.array(stacFeatureSchema).default([]),
});

export type CdseCatalogScene = SentinelCatalogScene;

export interface CdseClientOptions {
	clientId: string;
	clientSecret: string;
	fetchFn?: FetchFn;
	now?: () => Date;
	timeoutMs?: number;
}

export function createCdseClient(options: CdseClientOptions): SentinelProviderClient {
	const fetchFn: FetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
	const now = options.now ?? (() => new Date());
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	let cachedToken: { value: string; expiresAtMs: number } | null = null;

	async function fetchWithTimeout(
		url: string,
		init: RequestInit,
	): Promise<Response> {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		try {
			return await fetchFn(url, { ...init, signal: controller.signal });
		} finally {
			clearTimeout(timer);
		}
	}

	async function getAccessToken(): Promise<string> {
		const nowMs = now().getTime();
		if (
			cachedToken &&
			cachedToken.expiresAtMs - TOKEN_SAFETY_MARGIN_MS > nowMs
		) {
			return cachedToken.value;
		}

		const body = new URLSearchParams({
			grant_type: "client_credentials",
			client_id: options.clientId,
			client_secret: options.clientSecret,
		});

		const response = await fetchWithTimeout(CDSE_TOKEN_URL, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: body.toString(),
		});

		if (!response.ok) {
			throw new Error(`CDSE token request failed with HTTP ${response.status}`);
		}

		const parsed = tokenResponseSchema.parse(await response.json());
		cachedToken = {
			value: parsed.access_token,
			expiresAtMs: nowMs + parsed.expires_in * 1000,
		};
		return parsed.access_token;
	}

	return {
		providerName: "cdse",
		imageWidth: SENTINEL_IMAGE_WIDTH,
		imageHeight: SENTINEL_IMAGE_HEIGHT,

		async searchCatalog(
			sensor: SentinelSensor,
			search: SentinelCatalogSearchOptions,
		): Promise<SentinelCatalogScene[]> {
			const token = await getAccessToken();
			const maxCloudCoverPct =
				search.maxCloudCoverPct ?? SENTINEL_MAX_CLOUD_COVER_PCT;

			const payload: Record<string, unknown> = {
				bbox: [...search.bbox],
				datetime: `${search.fromIso}/${search.toIso}`,
				collections: [
					sensor === "sentinel-2" ? "sentinel-2-l2a" : "sentinel-1-grd",
				],
				limit: search.limit ?? 100,
			};

			// CDSE rejects eo:cloud_cover queries against sentinel-1-grd (SAR).
			if (sensor === "sentinel-2") {
				payload.filter = `eo:cloud_cover <= ${maxCloudCoverPct}`;
				payload["filter-lang"] = "cql2-text";
			}

			const response = await fetchWithTimeout(CDSE_CATALOG_SEARCH_URL, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
					Accept: "application/geo+json, application/json",
				},
				body: JSON.stringify(payload),
			});

			if (!response.ok) {
				throw new Error(
					`CDSE catalog search failed for ${sensor} with HTTP ${response.status}`,
				);
			}

			const parsed = stacSearchResponseSchema.parse(await response.json());
			const scenes: SentinelCatalogScene[] = parsed.features.map((feature) => {
				const rawCc = feature.properties["eo:cloud_cover"];
				return {
					sceneId: feature.id,
					capturedAt: new Date(feature.properties.datetime).toISOString(),
					cloudCoverPct:
						sensor === "sentinel-2" && typeof rawCc === "number"
							? Math.round(rawCc * 10) / 10
							: null,
				};
			});

			return deduplicateScenesByUtcDate(scenes, sensor);
		},

		async renderWaterMaskPng(
			sensor: SentinelSensor,
			render: SentinelRenderOptions,
		): Promise<Uint8Array> {
			const token = await getAccessToken();
			const capturedMs = Date.parse(render.capturedAt);
			const fromIso = new Date(capturedMs - MOSAIC_HALF_WINDOW_MS).toISOString();
			const toIso = new Date(capturedMs + MOSAIC_HALF_WINDOW_MS).toISOString();
			const mercatorBbox = boundsToWebMercatorBbox(render.bbox);

			const dataEntry =
				sensor === "sentinel-2"
					? {
							type: "sentinel-2-l2a",
							dataFilter: {
								timeRange: { from: fromIso, to: toIso },
								maxCloudCoverage: SENTINEL_MAX_CLOUD_COVER_PCT,
								mosaickingOrder: "leastCC",
							},
						}
					: {
							type: "sentinel-1-grd",
							dataFilter: {
								timeRange: { from: fromIso, to: toIso },
								acquisitionMode: "IW",
								polarization: "DV",
								mosaickingOrder: "mostRecent",
							},
							processing: {
								orthorectify: true,
								backCoeff: "GAMMA0_TERRAIN",
								speckleFilter: {
									type: "LEE",
									windowSizeX: 3,
									windowSizeY: 3,
								},
							},
						};

			const payload = {
				input: {
					bounds: {
						bbox: mercatorBbox,
						properties: { crs: EPSG_3857_CRS },
					},
					data: [dataEntry],
				},
				output: {
					width: render.width,
					height: render.height,
					responses: [
						{
							identifier: "default",
							format: { type: "image/png" },
						},
					],
				},
				evalscript:
					sensor === "sentinel-2"
						? SENTINEL_2_WATER_EVALSCRIPT
						: SENTINEL_1_WATER_EVALSCRIPT,
			};

			const response = await fetchWithTimeout(CDSE_PROCESS_URL, {
				method: "POST",
				headers: {
					Authorization: `Bearer ${token}`,
					"Content-Type": "application/json",
					Accept: "image/png",
				},
				body: JSON.stringify(payload),
			});

			if (!response.ok) {
				throw new Error(
					`CDSE process render failed for ${sensor} with HTTP ${response.status}`,
				);
			}

			const contentType = response.headers.get("content-type") ?? "";
			if (!contentType.toLowerCase().includes("image/png")) {
				throw new Error(
					`CDSE process returned unexpected content-type "${contentType}"`,
				);
			}

			const bytes = new Uint8Array(await response.arrayBuffer());
			if (!hasPngSignature(bytes)) {
				throw new Error(`CDSE process returned invalid PNG bytes for ${sensor}`);
			}
			return bytes;
		},
	};
}

export type CdseClient = SentinelProviderClient;
