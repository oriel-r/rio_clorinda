import { describe, expect, it } from "vitest";
import {
	createRoadClosuresLayerDefinition,
	ROAD_CLOSURES_CIRCLE_LAYER_ID,
	ROAD_CLOSURES_ICON_LAYER_ID,
	roadClosuresToFeatureCollection,
} from "./road-closures.layers";
import { getRoadClosureIconImageId } from "./road-closure-icon-image";
import { ROAD_CLOSURE_STATE_META } from "./road-closure-status";

const baseClosure = {
	id: "san-ignacio-de-loyola",
	title: "Paso Internacional San Ignacio de Loyola",
	description: "Circulación cortada en el paso internacional.",
	lng: -57.727228,
	lat: -25.265117,
	startsAt: "2026-12-21T03:00:00.000Z",
	endsAt: "2026-12-22T03:00:00.000Z",
	createdAt: "2026-12-20T21:35:00.000Z",
	updatedAt: "2026-12-20T21:35:00.000Z",
};

describe("road closures layers", () => {
	it("maps scheduled and active closures and omits expired ones", () => {
		expect(
			roadClosuresToFeatureCollection(
				[baseClosure],
				Date.parse("2026-12-21T02:00:00.000Z"),
			),
		).toEqual({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					id: "san-ignacio-de-loyola",
					geometry: { type: "Point", coordinates: [-57.727228, -25.265117] },
					properties: {
						roadClosureId: "san-ignacio-de-loyola",
						state: "scheduled",
					},
				},
			],
		});

		expect(
			roadClosuresToFeatureCollection(
				[baseClosure],
				Date.parse("2026-12-21T03:00:00.000Z"),
			),
		).toEqual({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					id: "san-ignacio-de-loyola",
					geometry: { type: "Point", coordinates: [-57.727228, -25.265117] },
					properties: {
						roadClosureId: "san-ignacio-de-loyola",
						state: "active",
					},
				},
			],
		});

		expect(
			roadClosuresToFeatureCollection(
				[baseClosure],
				Date.parse("2026-12-22T03:00:00.000Z"),
			),
		).toEqual({
			type: "FeatureCollection",
			features: [],
		});
	});

	it("builds a top layer definition ordered above markers with state-matched colors and icons", () => {
		const definition = createRoadClosuresLayerDefinition(
			[baseClosure],
			Date.parse("2026-12-21T03:00:00.000Z"),
		);
		expect(definition.slot).toBe("top");
		expect(definition.order).toBe(22);

		const circleLayer = definition.layers.find(
			(layer) => layer.id === ROAD_CLOSURES_CIRCLE_LAYER_ID,
		);
		expect((circleLayer?.paint as Record<string, unknown>)["circle-color"]).toEqual([
			"match",
			["get", "state"],
			"scheduled",
			ROAD_CLOSURE_STATE_META.scheduled.colorHex,
			ROAD_CLOSURE_STATE_META.active.colorHex,
		]);

		const iconLayer = definition.layers.find(
			(layer) => layer.id === ROAD_CLOSURES_ICON_LAYER_ID,
		);
		expect((iconLayer?.layout as Record<string, unknown>)["icon-image"]).toEqual([
			"match",
			["get", "state"],
			"scheduled",
			getRoadClosureIconImageId("scheduled"),
			getRoadClosureIconImageId("active"),
		]);
		expect((iconLayer?.layout as Record<string, unknown>)["icon-allow-overlap"]).toBe(
			true,
		);
		expect(
			(iconLayer?.layout as Record<string, unknown>)["icon-ignore-placement"],
		).toBe(true);
	});
});
