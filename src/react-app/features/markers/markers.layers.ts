import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
} from "@/features/map";
import { MARKER_TYPE_META } from "@/features/markers/marker-types";
import { LEGACY_MARKER_TYPE, type MarkerResponse } from "../../../shared/markers";

export const MARKERS_LAYER_ID = "markers";
export const MARKERS_SOURCE_ID = "markers-source";
export const MARKERS_CIRCLE_LAYER_ID = "markers-circles";
export const MARKERS_HIT_LAYER_ID = "markers-hit";
export const MARKERS_ICON_LAYER_ID = "markers-icons";

export const MARKERS_ICON_MIN_ZOOM = 14.5;

export function markersToFeatureCollection(
	markers: readonly MarkerResponse[],
	isMarkerVisible?: (marker: MarkerResponse) => boolean,
): GeoJsonSourceData {
	return {
		type: "FeatureCollection",
		features: markers
			.filter(
				(marker) =>
					marker.status !== "resolved" &&
					(isMarkerVisible === undefined || isMarkerVisible(marker)),
			)
			.map((marker) => ({
				type: "Feature",
				id: marker.id,
				geometry: { type: "Point", coordinates: [marker.lng, marker.lat] },
				properties: { markerId: marker.id, type: marker.type },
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
				id: MARKERS_HIT_LAYER_ID,
				type: "circle",
				source: MARKERS_SOURCE_ID,
				paint: {
					"circle-radius": 20,
					"circle-color": "#000000",
					"circle-opacity": 0,
					"circle-stroke-width": 0,
					"circle-stroke-opacity": 0,
				},
			},
			{
				id: MARKERS_CIRCLE_LAYER_ID,
				type: "circle",
				source: MARKERS_SOURCE_ID,
				paint: {
					"circle-radius": 11,
					"circle-color": [
						"match",
						["get", "type"],
						"calle-inundada",
						MARKER_TYPE_META["calle-inundada"].colorHex,
						"arbol-caido",
						MARKER_TYPE_META["arbol-caido"].colorHex,
						"poste-caido",
						MARKER_TYPE_META["poste-caido"].colorHex,
						"punto-de-donaciones",
						MARKER_TYPE_META["punto-de-donaciones"].colorHex,
						MARKER_TYPE_META[LEGACY_MARKER_TYPE].colorHex,
					],
					"circle-stroke-width": 2,
					"circle-stroke-color": "#ffffff",
				},
			},
			{
				id: MARKERS_ICON_LAYER_ID,
				type: "symbol",
				source: MARKERS_SOURCE_ID,
				minzoom: MARKERS_ICON_MIN_ZOOM,
				layout: {
					"icon-image": [
						"match",
						["get", "type"],
						"calle-inundada",
						"marker-icon-calle-inundada",
						"arbol-caido",
						"marker-icon-arbol-caido",
						"poste-caido",
						"marker-icon-poste-caido",
						"punto-de-donaciones",
						"marker-icon-punto-de-donaciones",
						"marker-icon-sin-clasificar",
					],
					"icon-size": [
						"interpolate",
						["linear"],
						["zoom"],
						MARKERS_ICON_MIN_ZOOM,
						0.5,
						16.5,
						0.92,
					],
					"icon-anchor": "center",
					"icon-allow-overlap": false,
					"icon-ignore-placement": false,
					"icon-padding": 6,
				},
				paint: {
					"icon-opacity": [
						"interpolate",
						["linear"],
						["zoom"],
						MARKERS_ICON_MIN_ZOOM,
						0,
						15.2,
						1,
					],
				},
			},
		],
	};
}
