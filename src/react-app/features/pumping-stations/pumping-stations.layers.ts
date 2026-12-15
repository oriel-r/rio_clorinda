import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
} from "@/features/map";
import { PUMPING_STATION_STATUS_META } from "@/features/pumping-stations/pumping-station-status";
import type { PumpingStationResponse } from "../../../shared/pumping-stations";

export const PUMPING_STATIONS_LAYER_ID = "pumping-stations";
export const PUMPING_STATIONS_SOURCE_ID = "pumping-stations-source";
export const PUMPING_STATIONS_HIT_LAYER_ID = "pumping-stations-hit";
export const PUMPING_STATIONS_CIRCLE_LAYER_ID = "pumping-stations-circles";
export const PUMPING_STATIONS_ICON_LAYER_ID = "pumping-stations-icons";
export const PUMPING_STATIONS_STATUS_LAYER_ID = "pumping-stations-status";

export const PUMPING_STATION_ICON_IMAGE_ID = "pumping-station-icon";
export const PUMPING_STATION_BASE_COLOR = "#0e7490";

export function pumpingStationsToFeatureCollection(
	stations: readonly PumpingStationResponse[],
): GeoJsonSourceData {
	return {
		type: "FeatureCollection",
		features: stations.map((station) => ({
			type: "Feature",
			id: station.id,
			geometry: { type: "Point", coordinates: [station.lng, station.lat] },
			properties: { pumpingStationId: station.id, status: station.status },
		})),
	};
}

export function createPumpingStationsLayerDefinition(
	stations: readonly PumpingStationResponse[],
): CustomMapLayerDefinition {
	return {
		id: PUMPING_STATIONS_LAYER_ID,
		sourceId: PUMPING_STATIONS_SOURCE_ID,
		source: {
			type: "geojson",
			data: pumpingStationsToFeatureCollection(stations),
		},
		slot: "top",
		order: 15,
		visible: true,
		interactive: true,
		layers: [
			{
				id: PUMPING_STATIONS_HIT_LAYER_ID,
				type: "circle",
				source: PUMPING_STATIONS_SOURCE_ID,
				paint: {
					"circle-radius": 22,
					"circle-color": "#000000",
					"circle-opacity": 0,
				},
			},
			{
				id: PUMPING_STATIONS_CIRCLE_LAYER_ID,
				type: "circle",
				source: PUMPING_STATIONS_SOURCE_ID,
				paint: {
					"circle-radius": 12,
					"circle-color": PUMPING_STATION_BASE_COLOR,
					"circle-stroke-width": 2,
					"circle-stroke-color": "#ffffff",
				},
			},
			{
				id: PUMPING_STATIONS_ICON_LAYER_ID,
				type: "symbol",
				source: PUMPING_STATIONS_SOURCE_ID,
				layout: {
					"icon-image": PUMPING_STATION_ICON_IMAGE_ID,
					"icon-size": 0.5,
					"icon-anchor": "center",
					"icon-allow-overlap": true,
					"icon-ignore-placement": true,
				},
			},
			{
				id: PUMPING_STATIONS_STATUS_LAYER_ID,
				type: "circle",
				source: PUMPING_STATIONS_SOURCE_ID,
				paint: {
					"circle-radius": 5.5,
					"circle-color": [
						"match",
						["get", "status"],
						"running",
						PUMPING_STATION_STATUS_META.running.colorHex,
						"stopped",
						PUMPING_STATION_STATUS_META.stopped.colorHex,
						PUMPING_STATION_STATUS_META.unknown.colorHex,
					],
					"circle-stroke-width": 1.5,
					"circle-stroke-color": "#ffffff",
					"circle-translate": [10, -10],
					"circle-translate-anchor": "viewport",
				},
			},
		],
	};
}
