import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
} from "@/features/map";
import type { EvacuationCenterResponse } from "../../../shared/evacuation-centers";

export const EVACUATION_CENTERS_LAYER_ID = "evacuation-centers";
export const EVACUATION_CENTERS_SOURCE_ID = "evacuation-centers-source";
export const EVACUATION_CENTERS_HIT_LAYER_ID = "evacuation-centers-hit";
export const EVACUATION_CENTERS_CIRCLE_LAYER_ID = "evacuation-centers-circles";
export const EVACUATION_CENTERS_ICON_LAYER_ID = "evacuation-centers-icons";

export const EVACUATION_CENTER_ICON_IMAGE_ID = "evacuation-center-icon";
export const EVACUATION_CENTER_BASE_COLOR = "#047857";

export function evacuationCentersToFeatureCollection(
	centers: readonly EvacuationCenterResponse[],
): GeoJsonSourceData {
	return {
		type: "FeatureCollection",
		features: centers.map((center) => ({
			type: "Feature",
			id: center.id,
			geometry: { type: "Point", coordinates: [center.lng, center.lat] },
			properties: { evacuationCenterId: center.id },
		})),
	};
}

export function createEvacuationCentersLayerDefinition(
	centers: readonly EvacuationCenterResponse[],
): CustomMapLayerDefinition {
	return {
		id: EVACUATION_CENTERS_LAYER_ID,
		sourceId: EVACUATION_CENTERS_SOURCE_ID,
		source: {
			type: "geojson",
			data: evacuationCentersToFeatureCollection(centers),
		},
		slot: "top",
		order: 16,
		visible: true,
		interactive: true,
		layers: [
			{
				id: EVACUATION_CENTERS_HIT_LAYER_ID,
				type: "circle",
				source: EVACUATION_CENTERS_SOURCE_ID,
				paint: {
					"circle-radius": 22,
					"circle-color": "#000000",
					"circle-opacity": 0,
				},
			},
			{
				id: EVACUATION_CENTERS_CIRCLE_LAYER_ID,
				type: "circle",
				source: EVACUATION_CENTERS_SOURCE_ID,
				paint: {
					"circle-radius": 12,
					"circle-color": EVACUATION_CENTER_BASE_COLOR,
					"circle-stroke-width": 2,
					"circle-stroke-color": "#ffffff",
				},
			},
			{
				id: EVACUATION_CENTERS_ICON_LAYER_ID,
				type: "symbol",
				source: EVACUATION_CENTERS_SOURCE_ID,
				layout: {
					"icon-image": EVACUATION_CENTER_ICON_IMAGE_ID,
					"icon-size": 0.5,
					"icon-anchor": "center",
					"icon-allow-overlap": true,
					"icon-ignore-placement": true,
				},
			},
		],
	};
}
