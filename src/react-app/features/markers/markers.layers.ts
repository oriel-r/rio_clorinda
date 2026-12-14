import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
} from "@/features/map";
import type { MarkerResponse } from "../../../shared/markers";

export const MARKERS_LAYER_ID = "markers";
export const MARKERS_SOURCE_ID = "markers-source";
export const MARKERS_CIRCLE_LAYER_ID = "markers-circles";

export function markersToFeatureCollection(
	markers: readonly MarkerResponse[],
): GeoJsonSourceData {
	return {
		type: "FeatureCollection",
		features: markers.map((marker) => ({
			type: "Feature",
			id: marker.id,
			geometry: { type: "Point", coordinates: [marker.lng, marker.lat] },
			properties: { markerId: marker.id },
		})),
	};
}

export function createMarkersLayerDefinition(
	markers: readonly MarkerResponse[],
): CustomMapLayerDefinition {
	return {
		id: MARKERS_LAYER_ID,
		sourceId: MARKERS_SOURCE_ID,
		source: { type: "geojson", data: markersToFeatureCollection(markers) },
		slot: "top",
		order: 20,
		visible: true,
		interactive: true,
		layers: [
			{
				id: MARKERS_CIRCLE_LAYER_ID,
				type: "circle",
				source: MARKERS_SOURCE_ID,
				paint: {
					"circle-radius": 8,
					"circle-color": "#e11d48",
					"circle-stroke-width": 2,
					"circle-stroke-color": "#ffffff",
				},
			},
		],
	};
}
