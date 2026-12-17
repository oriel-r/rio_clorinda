import { describe, expect, it } from "vitest";
import {
	createEvacuationCentersLayerDefinition,
	EVACUATION_CENTER_BASE_COLOR,
	EVACUATION_CENTER_ICON_IMAGE_ID,
	EVACUATION_CENTERS_ICON_LAYER_ID,
	evacuationCentersToFeatureCollection,
} from "./evacuation-centers.layers";

const center = {
	id: "escuela-12",
	name: "Escuela N° 12",
	lng: -57.72,
	lat: -25.29,
};

describe("evacuation centers layers", () => {
	it("maps centers to point features", () => {
		expect(evacuationCentersToFeatureCollection([center])).toEqual({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					id: "escuela-12",
					geometry: { type: "Point", coordinates: [-57.72, -25.29] },
					properties: { evacuationCenterId: "escuela-12" },
				},
			],
		});
	});

	it("builds a layer definition with the shelter icon and base color", () => {
		const definition = createEvacuationCentersLayerDefinition([center]);
		const iconLayer = definition.layers.find(
			(layer) => layer.id === EVACUATION_CENTERS_ICON_LAYER_ID,
		);
		expect((iconLayer?.layout as Record<string, unknown>)["icon-image"]).toBe(
			EVACUATION_CENTER_ICON_IMAGE_ID,
		);
		const circleLayer = definition.layers.find(
			(layer) => layer.type === "circle" && layer.id.includes("circles"),
		);
		expect((circleLayer?.paint as Record<string, unknown>)["circle-color"]).toBe(
			EVACUATION_CENTER_BASE_COLOR,
		);
	});
});
