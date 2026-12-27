import { z } from "zod";
import {
	SENTINEL_MAX_CLOUD_COVER_PCT,
	type SentinelSensor,
} from "../../../../shared/sentinel";
import type { FetchFn } from "../../hydrometry/sources/types";
import {
	deduplicateScenesByUtcDate,
	hasPngSignature,
	type SentinelCatalogScene,
	type SentinelCatalogSearchOptions,
	type SentinelProviderClient,
	type SentinelRenderOptions,
} from "./types";

export const PLANETARY_COMPUTER_STAC_SEARCH_URL =
	"https://planetarycomputer.microsoft.com/api/stac/v1/search";
export const PLANETARY_COMPUTER_DATA_BASE_URL =
	"https://planetarycomputer.microsoft.com/api/data/v1";

export const PLANETARY_COMPUTER_IMAGE_WIDTH = 1600;
export const PLANETARY_COMPUTER_IMAGE_HEIGHT = 1250;

// Center of Clorinda used to reject swath granules that only clip a corner of the AOI.
export const CLORINDA_TARGET_POINT: readonly [number, number] = [
	-57.7185, -25.2848,
];

const DEFAULT_TIMEOUT_MS = 25_000;

// PB04 baseline adds +1000 radiometric offset; SCL excludes nodata/clouds/shadows.
export const PC_SENTINEL_2_EXPRESSION =
	"where((SCL==0)|(SCL==1)|(SCL==3)|(SCL==8)|(SCL==9)|(SCL==10),-2,((B03-1000)-(B11-1000))/((B03-1000)+(B11-1000)+1))";
export const PC_SENTINEL_2_COLORMAP = JSON.stringify([
	[[-3, -0.02], [0, 0, 0, 0]],
	[[-0.02, 0.15], [56, 189, 248, 155]],
	[[0.15, 3], [2, 132, 199, 230]],
]);

export const PC_SENTINEL_1_EXPRESSION =
	"where((vv<=0)|(vh<=0),10,where((vv<0.022)&(vh<0.0065),1,where((vv<0.038)&(vh<0.011),2,0)))";
export const PC_SENTINEL_1_COLORMAP = JSON.stringify({
	"0": [0, 0, 0, 0],
	"1": [99, 102, 241, 225],
	"2": [167, 139, 250, 145],
	"10": [0, 0, 0, 0],
});

const ringSchema = z.array(z.array(z.number()).min(2)).min(3);
const geometrySchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("Polygon"),
		coordinates: z.array(ringSchema).min(1),
	}),
	z.object({
		type: z.literal("MultiPolygon"),
		coordinates: z.array(z.array(ringSchema).min(1)).min(1),
	}),
]);

type GeoJsonPolygonLike = z.infer<typeof geometrySchema>;

const stacFeatureSchema = z.object({
	id: z.string().min(1),
	bbox: z.array(z.number()).length(4).optional(),
	geometry: geometrySchema.optional(),
	properties: z.object({
		datetime: z.iso.datetime(),
		"eo:cloud_cover": z.number().min(0).max(100).optional(),
	}),
});

const stacSearchResponseSchema = z.object({
	features: z.array(stacFeatureSchema).default([]),
});

function pointInRing(
	point: readonly [number, number],
	ring: readonly (readonly number[])[],
): boolean {
	const [px, py] = point;
	let inside = false;
	for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
		const xi = ring[i][0];
		const yi = ring[i][1];
		const xj = ring[j][0];
		const yj = ring[j][1];
		const intersects =
			yi > py !== yj > py &&
			px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-18) + xi;
		if (intersects) {
			inside = !inside;
		}
	}
	return inside;
}

function pointInPolygonRings(
	point: readonly [number, number],
	rings: readonly (readonly (readonly number[])[])[],
): boolean {
	if (rings.length === 0 || !pointInRing(point, rings[0])) {
		return false;
	}
	for (let i = 1; i < rings.length; i += 1) {
		if (pointInRing(point, rings[i])) {
			return false;
		}
	}
	return true;
}

export function geometryContainsPoint(
	geometry: GeoJsonPolygonLike,
	point: readonly [number, number],
): boolean {
	if (geometry.type === "Polygon") {
		return pointInPolygonRings(point, geometry.coordinates);
	}
	return geometry.coordinates.some((polygon) =>
		pointInPolygonRings(point, polygon),
	);
}

function bboxContainsPoint(
	bbox: readonly number[],
	point: readonly [number, number],
): boolean {
	const [west, south, east, north] = bbox;
	return (
		point[0] >= west &&
		point[0] <= east &&
		point[1] >= south &&
		point[1] <= north
	);
}

export function buildPlanetaryComputerRenderUrl(
	sensor: SentinelSensor,
	render: SentinelRenderOptions,
): string {
	const [west, south, east, north] = render.bbox;
	const collection =
		sensor === "sentinel-2" ? "sentinel-2-l2a" : "sentinel-1-rtc";
	const params = new URLSearchParams({
		collection,
		item: render.sceneId,
		asset_as_band: "true",
		expression:
			sensor === "sentinel-2"
				? PC_SENTINEL_2_EXPRESSION
				: PC_SENTINEL_1_EXPRESSION,
		coord_crs: "EPSG:4326",
		dst_crs: "EPSG:3857",
		colormap:
			sensor === "sentinel-2"
				? PC_SENTINEL_2_COLORMAP
				: PC_SENTINEL_1_COLORMAP,
	});
	return `${PLANETARY_COMPUTER_DATA_BASE_URL}/item/bbox/${west},${south},${east},${north}/${render.width}x${render.height}.png?${params.toString()}`;
}

export interface PlanetaryComputerClientOptions {
	fetchFn?: FetchFn;
	now?: () => Date;
	timeoutMs?: number;
	targetPoint?: readonly [number, number];
}

export function createPlanetaryComputerClient(
	options: PlanetaryComputerClientOptions = {},
): SentinelProviderClient {
	const fetchFn: FetchFn =
		options.fetchFn ?? ((input, init) => fetch(input, init));
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const targetPoint = options.targetPoint ?? CLORINDA_TARGET_POINT;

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

	return {
		providerName: "planetary-computer",
		imageWidth: PLANETARY_COMPUTER_IMAGE_WIDTH,
		imageHeight: PLANETARY_COMPUTER_IMAGE_HEIGHT,

		async searchCatalog(
			sensor: SentinelSensor,
			search: SentinelCatalogSearchOptions,
		): Promise<SentinelCatalogScene[]> {
			const maxCloudCoverPct =
				search.maxCloudCoverPct ?? SENTINEL_MAX_CLOUD_COVER_PCT;

			const payload: Record<string, unknown> = {
				collections: [
					sensor === "sentinel-2" ? "sentinel-2-l2a" : "sentinel-1-rtc",
				],
				bbox: [...search.bbox],
				datetime: `${search.fromIso}/${search.toIso}`,
				limit: search.limit ?? 50,
			};

			// sentinel-1-rtc is SAR and does not support eo:cloud_cover queries.
			if (sensor === "sentinel-2") {
				payload.query = {
					"eo:cloud_cover": { lte: maxCloudCoverPct },
				};
			}

			const response = await fetchWithTimeout(
				PLANETARY_COMPUTER_STAC_SEARCH_URL,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Accept: "application/geo+json, application/json",
					},
					body: JSON.stringify(payload),
				},
			);

			if (!response.ok) {
				throw new Error(
					`Planetary Computer STAC search failed for ${sensor} with HTTP ${response.status}`,
				);
			}

			const parsed = stacSearchResponseSchema.parse(await response.json());
			const coveringScenes = parsed.features.filter((feature) => {
				if (feature.geometry) {
					return geometryContainsPoint(feature.geometry, targetPoint);
				}
				if (feature.bbox) {
					return bboxContainsPoint(feature.bbox, targetPoint);
				}
				return true;
			});

			const scenes: SentinelCatalogScene[] = coveringScenes.map((feature) => {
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
			const url = buildPlanetaryComputerRenderUrl(sensor, render);
			const response = await fetchWithTimeout(url, {
				method: "GET",
				headers: { Accept: "image/png" },
			});

			if (!response.ok) {
				throw new Error(
					`Planetary Computer render failed for ${sensor} (${render.sceneId}) with HTTP ${response.status}`,
				);
			}

			const contentType = response.headers.get("content-type") ?? "";
			if (!contentType.toLowerCase().includes("image/png")) {
				throw new Error(
					`Planetary Computer returned unexpected content-type "${contentType}"`,
				);
			}

			const bytes = new Uint8Array(await response.arrayBuffer());
			if (!hasPngSignature(bytes)) {
				throw new Error(
					`Planetary Computer returned invalid PNG bytes for ${sensor}`,
				);
			}
			return bytes;
		},
	};
}
