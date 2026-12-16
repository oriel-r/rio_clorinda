import {
	layers as basemapsLayers,
	namedFlavor,
} from "@protomaps/basemaps";
import type { MapOptions } from "maplibre-gl";
import { toPmtilesSourceUrl } from "@/features/map/pmtiles-protocol";
import { resolveDarkMode, type ThemeMode } from "@/stores/theme.store";

export type BasemapFlavor = "light" | "dark";
export type MapStyleSpecification = Exclude<
	MapOptions["style"],
	string | undefined
>;
export type MapLayerSpecification = ReturnType<typeof basemapsLayers>[number];

export const BASEMAP_SOURCE_ID = "protomaps";
export const BASEMAP_ATTRIBUTION =
	'<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>';

export interface BuildBasemapStyleOptions {
	pmtilesUrl: string;
	flavor: BasemapFlavor;
	glyphsUrl: string;
	spriteBaseUrl: string;
	lang?: string;
}

export function resolveBasemapFlavor(theme: ThemeMode): BasemapFlavor {
	return resolveDarkMode(theme) ? "dark" : "light";
}

const DROPPED_BASEMAP_LAYER_IDS = new Set(["address_label"]);

const BASEMAP_LAYER_MIN_ZOOM_OVERRIDES: Readonly<Record<string, number>> = {
	buildings: 15,
	pois: 15,
	places_subplace: 12,
	landuse_hospital: 13,
	landuse_school: 13,
	landuse_zoo: 13,
	landuse_beach: 13,
	landuse_pier: 14,
	roads_pier: 14,
};

// The full Protomaps style ships 71 layers; at the default zoom most of
// them only cost tile-parsing CPU and extra glyph files (house numbers,
// POI names). This keeps every overview layer (water, roads, localities)
// untouched and defers fine detail until the user actually zooms in.
export function toLightweightBasemapLayers(
	layers: readonly MapLayerSpecification[],
): MapLayerSpecification[] {
	const lightweight: MapLayerSpecification[] = [];
	for (const layer of layers) {
		if (DROPPED_BASEMAP_LAYER_IDS.has(layer.id)) {
			continue;
		}
		const override = BASEMAP_LAYER_MIN_ZOOM_OVERRIDES[layer.id];
		if (override === undefined) {
			lightweight.push(layer);
			continue;
		}
		lightweight.push({
			...layer,
			minzoom: Math.max(layer.minzoom ?? 0, override),
		} as MapLayerSpecification);
	}
	return lightweight;
}

export function buildBasemapStyle(
	options: BuildBasemapStyleOptions,
): MapStyleSpecification {
	const spriteBase = options.spriteBaseUrl.endsWith("/")
		? options.spriteBaseUrl.slice(0, -1)
		: options.spriteBaseUrl;

	return {
		version: 8,
		glyphs: options.glyphsUrl,
		sprite: `${spriteBase}/${options.flavor}`,
		sources: {
			[BASEMAP_SOURCE_ID]: {
				type: "vector",
				url: toPmtilesSourceUrl(options.pmtilesUrl),
				attribution: BASEMAP_ATTRIBUTION,
			},
		},
		layers: toLightweightBasemapLayers(
			basemapsLayers(BASEMAP_SOURCE_ID, namedFlavor(options.flavor), {
				lang: options.lang ?? "es",
			}),
		),
	};
}

export function findFirstLabelLayerId(
	layers: ReadonlyArray<{ id: string; type?: string }> | undefined,
): string | undefined {
	return layers?.find((layer) => layer.type === "symbol")?.id;
}
