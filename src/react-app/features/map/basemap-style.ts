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
		layers: basemapsLayers(BASEMAP_SOURCE_ID, namedFlavor(options.flavor), {
			lang: options.lang ?? "es",
		}),
	};
}

export function findFirstLabelLayerId(
	layers: ReadonlyArray<{ id: string; type?: string }> | undefined,
): string | undefined {
	return layers?.find((layer) => layer.type === "symbol")?.id;
}
