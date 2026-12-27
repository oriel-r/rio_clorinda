import type { AddLayerObject, MapLibreMap } from "maplibre-gl";
import {
	findFirstLabelLayerId,
	type MapLayerSpecification,
	type MapStyleSpecification,
} from "@/features/map/basemap-style";
import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
	MapLayerSourceConfig,
} from "@/features/map/layers.types";
import { toPmtilesSourceUrl } from "@/features/map/pmtiles-protocol";

type MapSourceSpecification = Parameters<MapLibreMap["addSource"]>[1];

interface GeoJsonLikeSource {
	setData?: (data: GeoJsonSourceData) => unknown;
	updateImage?: (options: {
		url: string;
		coordinates?: [
			[number, number],
			[number, number],
			[number, number],
			[number, number],
		];
	}) => unknown;
}

export interface MapSyncTarget {
	getStyle: () => Partial<MapStyleSpecification> | undefined;
	getSource: (id: string) => GeoJsonLikeSource | undefined;
	addSource: (id: string, source: MapSourceSpecification) => void;
	removeSource: (id: string) => void;
	getLayer: (id: string) => unknown;
	addLayer: (layer: AddLayerObject, beforeId?: string) => unknown;
	removeLayer: (id: string) => unknown;
	setLayoutProperty: (
		layerId: string,
		name: "visibility",
		value: "visible" | "none",
	) => unknown;
	setPaintProperty: (
		layerId: string,
		name: string,
		value: number,
	) => unknown;
}

export interface TrackedCustomLayerIds {
	layerIds: Set<string>;
	sourceIds: Set<string>;
	imageSourceUrls: Map<string, string>;
}

export function createTrackedCustomLayerIds(): TrackedCustomLayerIds {
	return {
		layerIds: new Set<string>(),
		sourceIds: new Set<string>(),
		imageSourceUrls: new Map<string, string>(),
	};
}

function toMapLibreSource(
	source: MapLayerSourceConfig,
): MapSourceSpecification {
	switch (source.type) {
		case "geojson":
			return {
				type: "geojson",
				data: source.data,
				...(source.cluster !== undefined ? { cluster: source.cluster } : {}),
				...(source.clusterMaxZoom !== undefined
					? { clusterMaxZoom: source.clusterMaxZoom }
					: {}),
				...(source.clusterRadius !== undefined
					? { clusterRadius: source.clusterRadius }
					: {}),
			};
		case "pmtiles-vector":
			return {
				type: "vector",
				url: toPmtilesSourceUrl(source.url),
				...(source.attribution ? { attribution: source.attribution } : {}),
			};
		case "raster":
			return {
				type: "raster",
				...(source.tiles ? { tiles: source.tiles } : {}),
				...(source.url ? { url: source.url } : {}),
				...(source.tileSize !== undefined ? { tileSize: source.tileSize } : {}),
				...(source.bounds ? { bounds: source.bounds } : {}),
				...(source.attribution ? { attribution: source.attribution } : {}),
			};
		case "image":
			return {
				type: "image",
				url: source.url,
				coordinates: source.coordinates,
			};
	}
}

const OPACITY_PROPERTIES_BY_LAYER_TYPE: Partial<
	Record<MapLayerSpecification["type"], readonly string[]>
> = {
	fill: ["fill-opacity"],
	line: ["line-opacity"],
	circle: ["circle-opacity"],
	raster: ["raster-opacity"],
	heatmap: ["heatmap-opacity"],
	symbol: ["icon-opacity", "text-opacity"],
	"fill-extrusion": ["fill-extrusion-opacity"],
};

function readNumericPaintProperty(
	layer: MapLayerSpecification,
	property: string,
): number {
	const paint = layer.paint as Record<string, unknown> | undefined;
	const value = paint?.[property];
	return typeof value === "number" && Number.isFinite(value) ? value : 1;
}

function applyLayerOpacity(
	map: MapSyncTarget,
	layer: MapLayerSpecification,
	opacity: number,
): void {
	const properties = OPACITY_PROPERTIES_BY_LAYER_TYPE[layer.type];
	if (!properties) {
		return;
	}
	const paint = layer.paint as Record<string, unknown> | undefined;
	for (const property of properties) {
		const rawBase = paint?.[property];
		if (Array.isArray(rawBase) && opacity === 1) {
			continue;
		}
		const baseOpacity = readNumericPaintProperty(layer, property);
		map.setPaintProperty(layer.id, property, baseOpacity * opacity);
	}
}

function sortLayerDefinitions(
	definitions: ReadonlyArray<CustomMapLayerDefinition>,
): CustomMapLayerDefinition[] {
	return [...definitions].sort((a, b) => {
		const orderDiff = (a.order ?? 0) - (b.order ?? 0);
		return orderDiff !== 0 ? orderDiff : a.id.localeCompare(b.id);
	});
}

export function syncCustomLayersToMap(
	map: MapSyncTarget,
	definitions: ReadonlyArray<CustomMapLayerDefinition>,
	trackedIds: TrackedCustomLayerIds,
): void {
	const desiredLayerIds = new Set<string>();
	const desiredSourceIds = new Set<string>();

	for (const definition of definitions) {
		desiredSourceIds.add(definition.sourceId);
		for (const subLayer of definition.layers) {
			desiredLayerIds.add(subLayer.id);
		}
	}

	// Remove layers before their sources so MapLibre never rejects source removal.
	for (const previousLayerId of trackedIds.layerIds) {
		if (!desiredLayerIds.has(previousLayerId) && map.getLayer(previousLayerId)) {
			map.removeLayer(previousLayerId);
		}
	}

	for (const previousSourceId of trackedIds.sourceIds) {
		if (
			!desiredSourceIds.has(previousSourceId) &&
			map.getSource(previousSourceId)
		) {
			map.removeSource(previousSourceId);
		}
		if (!desiredSourceIds.has(previousSourceId)) {
			trackedIds.imageSourceUrls.delete(previousSourceId);
		}
	}

	const firstLabelLayerId = findFirstLabelLayerId(map.getStyle()?.layers);

	for (const definition of sortLayerDefinitions(definitions)) {
		const existingSource = map.getSource(definition.sourceId);
		if (!existingSource) {
			map.addSource(definition.sourceId, toMapLibreSource(definition.source));
			if (definition.source.type === "image") {
				trackedIds.imageSourceUrls.set(definition.sourceId, definition.source.url);
			}
		} else if (
			definition.source.type === "geojson" &&
			typeof existingSource.setData === "function"
		) {
			existingSource.setData(definition.source.data);
		} else if (
			definition.source.type === "image" &&
			trackedIds.imageSourceUrls.get(definition.sourceId) !== definition.source.url
		) {
			if (typeof existingSource.updateImage === "function") {
				existingSource.updateImage({
					url: definition.source.url,
					coordinates: definition.source.coordinates,
				});
			} else {
				for (const subLayer of definition.layers) {
					if (map.getLayer(subLayer.id)) {
						map.removeLayer(subLayer.id);
					}
				}
				map.removeSource(definition.sourceId);
				map.addSource(definition.sourceId, toMapLibreSource(definition.source));
			}
			trackedIds.imageSourceUrls.set(definition.sourceId, definition.source.url);
		}

		const beforeId =
			(definition.slot ?? "below-labels") === "below-labels"
				? firstLabelLayerId
				: undefined;
		const visibility = definition.visible === false ? "none" : "visible";
		const opacity = Math.min(1, Math.max(0, definition.opacity ?? 1));

		for (const subLayer of definition.layers) {
			if (!map.getLayer(subLayer.id)) {
				map.addLayer(subLayer, beforeId);
			}
			map.setLayoutProperty(subLayer.id, "visibility", visibility);
			applyLayerOpacity(map, subLayer, opacity);
		}
	}

	trackedIds.layerIds = desiredLayerIds;
	trackedIds.sourceIds = desiredSourceIds;
}

export function getInteractiveSubLayerMap(
	definitions: ReadonlyArray<CustomMapLayerDefinition>,
): Map<string, string> {
	const map = new Map<string, string>();
	for (const definition of definitions) {
		if (definition.visible === false || !definition.interactive) {
			continue;
		}
		for (const subLayer of definition.layers) {
			map.set(subLayer.id, definition.id);
		}
	}
	return map;
}
