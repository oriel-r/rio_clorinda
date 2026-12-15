import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
} from "@/features/map";
import type { HydrometryStationSnapshot } from "../../../shared/api";
import { FLOOD_STATUS_META } from "@/features/hydrometry/hydrometry.labels";

export const HYDROMETRY_LAYER_ID = "hydrometry-stations";
export const HYDROMETRY_SOURCE_ID = "hydrometry-stations-source";
export const HYDROMETRY_CIRCLE_LAYER_ID = "hydrometry-stations-circles";

export function stationsToFeatureCollection(
	stations: readonly HydrometryStationSnapshot[],
): GeoJsonSourceData {
	return {
		type: "FeatureCollection",
		features: stations.map((station) => ({
			type: "Feature",
			id: station.id,
			geometry: {
				type: "Point",
				coordinates: [station.coordinates[0], station.coordinates[1]],
			},
			properties: {
				stationId: station.id,
				name: station.name,
				river: station.river,
				role: station.role,
				floodStatus: station.reading?.floodStatus ?? "unknown",
				levelMeters: station.reading?.levelMeters ?? null,
				isProxied: station.isProxied,
				syncStatus: station.syncStatus,
			},
		})),
	};
}

export interface CreateHydrometryLayerDefinitionOptions {
	visible?: boolean;
}

export function createHydrometryLayerDefinition(
	stations: readonly HydrometryStationSnapshot[],
	options: CreateHydrometryLayerDefinitionOptions = {},
): CustomMapLayerDefinition {
	return {
		id: HYDROMETRY_LAYER_ID,
		sourceId: HYDROMETRY_SOURCE_ID,
		source: {
			type: "geojson",
			data: stationsToFeatureCollection(stations),
		},
		slot: "top",
		order: 10,
		visible: options.visible ?? true,
		interactive: true,
		layers: [
			{
				id: HYDROMETRY_CIRCLE_LAYER_ID,
				type: "circle",
				source: HYDROMETRY_SOURCE_ID,
				paint: {
					"circle-radius": 7,
					"circle-color": [
						"match",
						["get", "floodStatus"],
						"normal",
						FLOOD_STATUS_META.normal.colorHex,
						"low",
						FLOOD_STATUS_META.low.colorHex,
						"alert",
						FLOOD_STATUS_META.alert.colorHex,
						"evacuation",
						FLOOD_STATUS_META.evacuation.colorHex,
						FLOOD_STATUS_META.unknown.colorHex,
					],
					"circle-stroke-width": 2,
					"circle-stroke-color": "#ffffff",
				},
			},
		],
	};
}
