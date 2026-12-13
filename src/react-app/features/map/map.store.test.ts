import { afterEach, describe, expect, it } from "vitest";
import type { CustomMapLayerDefinition } from "@/features/map/layers.types";
import { CLORINDA_DEFAULT_ZOOM } from "@/features/map/map.config";
import { useMapStore } from "@/features/map/map.store";

function createTestLayer(
	overrides: Partial<CustomMapLayerDefinition> = {},
): CustomMapLayerDefinition {
	return {
		id: "rios",
		sourceId: "rios-src",
		source: {
			type: "geojson",
			data: { type: "FeatureCollection", features: [] },
		},
		layers: [
			{
				id: "rios-line",
				type: "line",
				source: "rios-src",
			},
		],
		...overrides,
	};
}

describe("useMapStore", () => {
	afterEach(() => {
		useMapStore.getState().reset();
	});

	it("registers, updates GeoJSON data, toggles visibility, and clamps opacity", () => {
		const store = useMapStore.getState();
		store.registerLayer(createTestLayer());

		const nextGeoJson = {
			type: "FeatureCollection" as const,
			features: [
				{
					type: "Feature" as const,
					geometry: { type: "Point" as const, coordinates: [-57.72, -25.28] },
					properties: { name: "Riacho El Porteño" },
				},
			],
		};

		useMapStore.getState().updateGeoJsonData("rios", nextGeoJson);
		expect(useMapStore.getState().layers.rios?.source).toEqual({
			type: "geojson",
			data: nextGeoJson,
		});

		useMapStore.getState().toggleLayerVisibility("rios");
		expect(useMapStore.getState().layers.rios?.visible).toBe(false);

		useMapStore.getState().setLayerOpacity("rios", 2.5);
		expect(useMapStore.getState().layers.rios?.opacity).toBe(1);

		useMapStore.getState().setLayerOpacity("rios", -0.4);
		expect(useMapStore.getState().layers.rios?.opacity).toBe(0);
	});

	it("clears selectedFeature when its layer is hidden or unregistered", () => {
		const store = useMapStore.getState();
		store.registerLayer(createTestLayer({ interactive: true }));
		store.setSelectedFeature({
			layerId: "rios",
			mapLayerId: "rios-line",
			lngLat: [-57.72, -25.28],
			properties: { name: "Río Pilcomayo" },
		});

		useMapStore.getState().setLayerVisibility("rios", false);
		expect(useMapStore.getState().selectedFeature).toBeNull();

		useMapStore.getState().setLayerVisibility("rios", true);
		useMapStore.getState().setSelectedFeature({
			layerId: "rios",
			mapLayerId: "rios-line",
			lngLat: [-57.72, -25.28],
			properties: { name: "Río Pilcomayo" },
		});

		useMapStore.getState().unregisterLayer("rios");
		expect(useMapStore.getState().layers.rios).toBeUndefined();
		expect(useMapStore.getState().selectedFeature).toBeNull();
	});

	it("tracks viewport state and resets cleanly", () => {
		useMapStore.getState().setViewportState({ zoom: 15, bearing: 45 });
		useMapStore.getState().setReady(true);
		useMapStore.getState().setError("tile warning");

		expect(useMapStore.getState().zoom).toBe(15);
		expect(useMapStore.getState().bearing).toBe(45);
		expect(useMapStore.getState().isReady).toBe(true);
		expect(useMapStore.getState().error).toBe("tile warning");

		useMapStore.getState().reset();
		expect(useMapStore.getState().zoom).toBe(CLORINDA_DEFAULT_ZOOM);
		expect(useMapStore.getState().bearing).toBe(0);
		expect(useMapStore.getState().isReady).toBe(false);
		expect(useMapStore.getState().error).toBeNull();
	});
});
