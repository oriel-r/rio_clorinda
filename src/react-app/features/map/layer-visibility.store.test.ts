import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	MAP_LAYER_VISIBILITY_STORAGE_KEY,
	resolveSentinelVisibility,
	useMapLayerVisibilityStore,
} from "./layer-visibility.store";

function readPersistedState(): {
	hydrometryStations: boolean;
	pumpingStations: boolean;
	evacuationCenters: boolean;
	roadClosures: boolean;
	markerTypes: Record<string, boolean>;
} {
	const raw = window.localStorage.getItem(MAP_LAYER_VISIBILITY_STORAGE_KEY);
	if (!raw) {
		throw new Error("expected persisted layer visibility");
	}
	return JSON.parse(raw).state as {
		hydrometryStations: boolean;
		pumpingStations: boolean;
		evacuationCenters: boolean;
		roadClosures: boolean;
		markerTypes: Record<string, boolean>;
	};
}

beforeEach(() => {
	window.localStorage.clear();
	useMapLayerVisibilityStore.getState().resetLayerVisibility();
});

afterEach(() => {
	window.localStorage.clear();
	useMapLayerVisibilityStore.getState().resetLayerVisibility();
});

describe("useMapLayerVisibilityStore", () => {
	it("defaults every layer and marker type to visible", () => {
		const state = useMapLayerVisibilityStore.getState();
		expect(state.hydrometryStations).toBe(true);
		expect(state.pumpingStations).toBe(true);
		expect(state.evacuationCenters).toBe(true);
		expect(state.roadClosures).toBe(true);
		expect(state.markerTypes).toEqual({
			"calle-inundada": true,
			"arbol-caido": true,
			"poste-caido": true,
			"punto-de-donaciones": true,
			"sin-clasificar": true,
		});
	});

	it("toggles stations and marker types independently", () => {
		const store = useMapLayerVisibilityStore.getState();
		store.toggleHydrometryVisible();
		store.setPumpingStationsVisible(false);
		store.setEvacuationCentersVisible(false);
		store.setRoadClosuresVisible(false);
		store.setMarkerTypeVisible("arbol-caido", false);
		store.toggleMarkerTypeVisible("calle-inundada");

		const state = useMapLayerVisibilityStore.getState();
		expect(state.hydrometryStations).toBe(false);
		expect(state.pumpingStations).toBe(false);
		expect(state.evacuationCenters).toBe(false);
		expect(state.roadClosures).toBe(false);
		expect(state.markerTypes["arbol-caido"]).toBe(false);
		expect(state.markerTypes["calle-inundada"]).toBe(false);
		expect(state.markerTypes["poste-caido"]).toBe(true);
	});

	it("persists the chosen configuration to localStorage", () => {
		const store = useMapLayerVisibilityStore.getState();
		store.setHydrometryVisible(false);
		store.setPumpingStationsVisible(false);
		store.setEvacuationCentersVisible(false);
		store.setRoadClosuresVisible(false);
		store.setMarkerTypeVisible("punto-de-donaciones", false);

		const persisted = readPersistedState();
		expect(persisted.hydrometryStations).toBe(false);
		expect(persisted.pumpingStations).toBe(false);
		expect(persisted.evacuationCenters).toBe(false);
		expect(persisted.roadClosures).toBe(false);
		expect(persisted.markerTypes["punto-de-donaciones"]).toBe(false);
		expect(persisted.markerTypes["calle-inundada"]).toBe(true);
	});

	it("rehydrates a previously persisted configuration", async () => {
		window.localStorage.setItem(
			MAP_LAYER_VISIBILITY_STORAGE_KEY,
			JSON.stringify({
				state: {
					hydrometryStations: false,
					pumpingStations: false,
					evacuationCenters: false,
					roadClosures: false,
					markerTypes: {
						"calle-inundada": false,
						"arbol-caido": true,
						"poste-caido": true,
						"punto-de-donaciones": true,
						"sin-clasificar": false,
					},
				},
				version: 1,
			}),
		);

		await useMapLayerVisibilityStore.persist.rehydrate();

		const state = useMapLayerVisibilityStore.getState();
		expect(state.hydrometryStations).toBe(false);
		expect(state.pumpingStations).toBe(false);
		expect(state.evacuationCenters).toBe(false);
		expect(state.roadClosures).toBe(false);
		expect(state.markerTypes["calle-inundada"]).toBe(false);
		expect(state.markerTypes["sin-clasificar"]).toBe(false);
		expect(state.markerTypes["arbol-caido"]).toBe(true);
	});

	it("sanitizes corrupt persisted values back to visible defaults", async () => {
		window.localStorage.setItem(
			MAP_LAYER_VISIBILITY_STORAGE_KEY,
			JSON.stringify({
				state: {
					hydrometryStations: "yes",
					pumpingStations: "nope",
					evacuationCenters: 0,
					roadClosures: "hidden",
					markerTypes: {
						"calle-inundada": "no",
						"tipo-que-no-existe": false,
					},
				},
				version: 1,
			}),
		);

		await useMapLayerVisibilityStore.persist.rehydrate();

		const state = useMapLayerVisibilityStore.getState();
		expect(state.hydrometryStations).toBe(true);
		expect(state.pumpingStations).toBe(true);
		expect(state.evacuationCenters).toBe(true);
		expect(state.roadClosures).toBe(true);
		expect(state.markerTypes).toEqual({
			"calle-inundada": true,
			"arbol-caido": true,
			"poste-caido": true,
			"punto-de-donaciones": true,
			"sin-clasificar": true,
		});
	});

	it("resets every layer back to visible and persists the reset", () => {
		const store = useMapLayerVisibilityStore.getState();
		store.setHydrometryVisible(false);
		store.setPumpingStationsVisible(false);
		store.setEvacuationCentersVisible(false);
		store.setRoadClosuresVisible(false);
		store.setMarkerTypeVisible("poste-caido", false);
		store.resetLayerVisibility();

		const state = useMapLayerVisibilityStore.getState();
		expect(state.hydrometryStations).toBe(true);
		expect(state.pumpingStations).toBe(true);
		expect(state.evacuationCenters).toBe(true);
		expect(state.roadClosures).toBe(true);
		expect(state.markerTypes["poste-caido"]).toBe(true);
		const persisted = readPersistedState();
		expect(persisted.hydrometryStations).toBe(true);
		expect(persisted.pumpingStations).toBe(true);
		expect(persisted.evacuationCenters).toBe(true);
		expect(persisted.roadClosures).toBe(true);
		expect(persisted.markerTypes["poste-caido"]).toBe(true);
	});

	it("resolves automatic freshest Sentinel sensor, respects constrained connections, and persists overrides", () => {
		expect(
			resolveSentinelVisibility(
				{ sentinel2Override: null, sentinel1Override: null },
				"sentinel-1",
				false,
			),
		).toEqual({ "sentinel-2": false, "sentinel-1": true });

		expect(
			resolveSentinelVisibility(
				{ sentinel2Override: null, sentinel1Override: null },
				"sentinel-2",
				true,
			),
		).toEqual({ "sentinel-2": false, "sentinel-1": false });

		expect(
			resolveSentinelVisibility(
				{ sentinel2Override: true, sentinel1Override: false },
				"sentinel-1",
				true,
			),
		).toEqual({ "sentinel-2": true, "sentinel-1": false });

		const store = useMapLayerVisibilityStore.getState();
		store.setSentinelSensorVisible("sentinel-2", true);
		store.setSentinelOpacity(0.5);
		store.setSelectedSentinelScanId("sentinel-2", "s2-1");

		const updated = useMapLayerVisibilityStore.getState();
		expect(updated.sentinel2Override).toBe(true);
		expect(updated.sentinelOpacity).toBe(0.5);
		expect(updated.selectedSentinelScanIds["sentinel-2"]).toBe("s2-1");
	});
});
