import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
} from "@/features/map";
import { getRoadClosureIconImageId } from "@/features/road-closures/road-closure-icon-image";
import { ROAD_CLOSURE_STATE_META } from "@/features/road-closures/road-closure-status";
import {
	resolveRoadClosureState,
	type RoadClosureResponse,
} from "../../../shared/road-closures";

export const ROAD_CLOSURES_LAYER_ID = "road-closures";
export const ROAD_CLOSURES_SOURCE_ID = "road-closures-source";
export const ROAD_CLOSURES_HIT_LAYER_ID = "road-closures-hit";
export const ROAD_CLOSURES_CIRCLE_LAYER_ID = "road-closures-circles";
export const ROAD_CLOSURES_ICON_LAYER_ID = "road-closures-icons";

export function roadClosuresToFeatureCollection(
	closures: readonly RoadClosureResponse[],
	nowMs: number = Date.now(),
): GeoJsonSourceData {
	const features = [];
	for (const closure of closures) {
		const state = resolveRoadClosureState(closure, nowMs);
		if (state === "expired") {
			continue;
		}
		features.push({
			type: "Feature" as const,
			id: closure.id,
			geometry: { type: "Point" as const, coordinates: [closure.lng, closure.lat] },
			properties: { roadClosureId: closure.id, state },
		});
	}
	return {
		type: "FeatureCollection",
		features,
	};
}

export function createRoadClosuresLayerDefinition(
	closures: readonly RoadClosureResponse[],
	nowMs: number = Date.now(),
): CustomMapLayerDefinition {
	return {
		id: ROAD_CLOSURES_LAYER_ID,
		sourceId: ROAD_CLOSURES_SOURCE_ID,
		source: {
			type: "geojson",
			data: roadClosuresToFeatureCollection(closures, nowMs),
		},
		slot: "top",
		order: 22,
		visible: true,
		interactive: true,
		layers: [
			{
				id: ROAD_CLOSURES_HIT_LAYER_ID,
				type: "circle",
				source: ROAD_CLOSURES_SOURCE_ID,
				paint: {
					"circle-radius": 22,
					"circle-color": "#000000",
					"circle-opacity": 0,
				},
			},
			{
				id: ROAD_CLOSURES_CIRCLE_LAYER_ID,
				type: "circle",
				source: ROAD_CLOSURES_SOURCE_ID,
				paint: {
					"circle-radius": 12,
					"circle-color": [
						"match",
						["get", "state"],
						"scheduled",
						ROAD_CLOSURE_STATE_META.scheduled.colorHex,
						ROAD_CLOSURE_STATE_META.active.colorHex,
					],
					"circle-stroke-width": 2,
					"circle-stroke-color": "#ffffff",
				},
			},
			{
				id: ROAD_CLOSURES_ICON_LAYER_ID,
				type: "symbol",
				source: ROAD_CLOSURES_SOURCE_ID,
				layout: {
					"icon-image": [
						"match",
						["get", "state"],
						"scheduled",
						getRoadClosureIconImageId("scheduled"),
						getRoadClosureIconImageId("active"),
					],
					"icon-size": 0.5,
					"icon-anchor": "center",
					"icon-allow-overlap": true,
					"icon-ignore-placement": true,
				},
			},
		],
	};
}
