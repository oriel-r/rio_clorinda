import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	MAP_LAYER_VISIBILITY_STORAGE_KEY,
	useMapLayerVisibilityStore,
} from "./layer-visibility.store";

function readPersistedState(): {
	hydrometryStations: boolean;
	markerTypes: Record<string, boolean>;
} {
	const raw = window.localStorage.getItem(
		MAP_LAYER_VISIBILITY_STORAGE_KEY,
	);
	if (!raw) {
		throw new Error("expected persisted layer visibility");
	}
	return JSON.parse(raw).state as {
		hydrometryStations: boolean;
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
		store.setMarkerTypeVisible("arbol-caido", false);
		store.toggleMarkerTypeVisible("calle-inundada");

		const state = useMapLayerVisibilityStore.getState();
		expect(state.hydrometryStations).toBe(false);
		expect(state.markerTypes["arbol-caido"]).toBe(false);
		expect(state.markerTypes["calle-inundada"]).toBe(false);
		expect(state.markerTypes["poste-caido"]).toBe(true);
	});

	it("persists the chosen configuration to localStorage", () => {
		const store = useMapLayerVisibilityStore.getState();
		store.setHydrometryVisible(false);
		store.setMarkerTypeVisible("punto-de-donaciones", false);

		const persisted = readPersistedState();
		expect(persisted.hydrometryStations).toBe(false);
		expect(persisted.markerTypes["punto-de-donaciones"]).toBe(false);
		expect(persisted.markerTypes["calle-inundada"]).toBe(true);
	});

	it("rehydrates a previously persisted configuration", async () => {
		window.localStorage.setItem(
			MAP_LAYER_VISIBILITY_STORAGE_KEY,
			JSON.stringify({
				state: {
					hydrometryStations: false,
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
		store.setMarkerTypeVisible("poste-caido", false);
		store.resetLayerVisibility();

		const state = useMapLayerVisibilityStore.getState();
		expect(state.hydrometryStations).toBe(true);
		expect(state.markerTypes["poste-caido"]).toBe(true);
		expect(readPersistedState().hydrometryStations).toBe(true);
		expect(readPersistedState().markerTypes["poste-caido"]).toBe(true);
	});
});
