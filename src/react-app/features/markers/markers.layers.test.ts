import { describe, expect, it } from "vitest";
import {
	createMarkersLayerDefinition,
	MARKERS_LAYER_ID,
	markersToFeatureCollection,
} from "./markers.layers";

const marker = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
	lng: -57.7,
	lat: -25.28,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
};

describe("markers layers", () => {
	it("maps markers to point features in lng/lat order", () => {
		expect(markersToFeatureCollection([marker])).toEqual({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					id: marker.id,
					geometry: { type: "Point", coordinates: [-57.7, -25.28] },
					properties: { markerId: marker.id },
				},
			],
		});
	});

	it("defines an interactive, toggleable layer", () => {
		const definition = createMarkersLayerDefinition([]);
		expect(definition.id).toBe(MARKERS_LAYER_ID);
		expect(definition.interactive).toBe(true);
		expect(definition.visible).toBe(true);
	});
});
