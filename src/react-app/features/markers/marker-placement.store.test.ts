import { beforeEach, describe, expect, it } from "vitest";
import { useMarkerPlacementStore } from "./marker-placement.store";

const POSITION = { lng: -57.71, lat: -25.29 };

function resetStore() {
	useMarkerPlacementStore.setState({
		isPlacing: false,
		draft: null,
		isLocatingUserLocation: false,
		locationError: null,
		locateNonce: 0,
	});
}

describe("useMarkerPlacementStore", () => {
	beforeEach(resetStore);

	it("toggles and sets placement mode", () => {
		const { togglePlacing, setPlacing } = useMarkerPlacementStore.getState();
		togglePlacing();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);
		setPlacing(false);
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);
	});

	it("tracks locating state and location error", () => {
		const { setLocatingUserLocation, setLocationError } =
			useMarkerPlacementStore.getState();
		setLocatingUserLocation(true);
		setLocationError("Permiso de ubicación denegado.");
		expect(useMarkerPlacementStore.getState().isLocatingUserLocation).toBe(
			true,
		);
		expect(useMarkerPlacementStore.getState().locationError).toBe(
			"Permiso de ubicación denegado.",
		);
	});

	it("resets locating state and location error when placement ends", () => {
		useMarkerPlacementStore.setState({
			isPlacing: true,
			draft: { type: "poste-caido", position: POSITION, positionSource: "gps" },
			isLocatingUserLocation: true,
			locationError: "error",
		});
		useMarkerPlacementStore.getState().setPlacing(false);
		expect(useMarkerPlacementStore.getState()).toMatchObject({
			isPlacing: false,
			draft: null,
			isLocatingUserLocation: false,
			locationError: null,
		});

		useMarkerPlacementStore.setState({
			isPlacing: true,
			draft: { type: "poste-caido", position: POSITION, positionSource: "gps" },
			isLocatingUserLocation: true,
			locationError: "error",
		});
		useMarkerPlacementStore.getState().togglePlacing();
		expect(useMarkerPlacementStore.getState()).toMatchObject({
			isPlacing: false,
			draft: null,
			isLocatingUserLocation: false,
			locationError: null,
		});
	});

	it("clears the previous location error when placement starts again", () => {
		useMarkerPlacementStore.setState({ locationError: "error" });
		useMarkerPlacementStore.getState().togglePlacing();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);
		expect(useMarkerPlacementStore.getState().locationError).toBeNull();
	});

	it("selecting a type creates a positionless draft and asks for location", () => {
		useMarkerPlacementStore.getState().togglePlacing();
		const nonceBefore = useMarkerPlacementStore.getState().locateNonce;
		useMarkerPlacementStore.getState().selectDraftType("calle-inundada");
		const state = useMarkerPlacementStore.getState();
		expect(state.draft).toEqual({
			type: "calle-inundada",
			position: null,
			positionSource: null,
		});
		expect(state.locateNonce).toBe(nonceBefore + 1);
	});

	it("keeps the position when re-selecting a type, without re-locating", () => {
		const store = useMarkerPlacementStore.getState();
		store.selectDraftType("arbol-caido");
		store.setDraftPosition(POSITION, "map");
		const nonce = useMarkerPlacementStore.getState().locateNonce;
		store.selectDraftType("poste-caido");
		const state = useMarkerPlacementStore.getState();
		expect(state.draft).toEqual({
			type: "poste-caido",
			position: POSITION,
			positionSource: "map",
		});
		expect(state.locateNonce).toBe(nonce);
	});

	it("tapping the map moves the draft and clears the location error", () => {
		const store = useMarkerPlacementStore.getState();
		store.selectDraftType("punto-de-donaciones");
		store.setLocationError("Permiso de ubicación denegado.");
		store.setDraftPosition(POSITION, "map");
		const state = useMarkerPlacementStore.getState();
		expect(state.draft?.position).toEqual(POSITION);
		expect(state.draft?.positionSource).toBe("map");
		expect(state.locationError).toBeNull();
	});

	it("going back to the picker drops the draft but stays placing", () => {
		const store = useMarkerPlacementStore.getState();
		store.selectDraftType("calle-inundada");
		store.setDraftPosition(POSITION, "gps");
		store.backToTypePicker();
		const state = useMarkerPlacementStore.getState();
		expect(state.isPlacing).toBe(true);
		expect(state.draft).toBeNull();
	});

	it("clearDraft cancels creation entirely", () => {
		const store = useMarkerPlacementStore.getState();
		store.selectDraftType("calle-inundada");
		store.setDraftPosition(POSITION, "gps");
		store.clearDraft();
		expect(useMarkerPlacementStore.getState()).toMatchObject({
			isPlacing: false,
			draft: null,
			isLocatingUserLocation: false,
			locationError: null,
		});
	});

	it("requestLocation asks for a fresh fix and clears the error", () => {
		const store = useMarkerPlacementStore.getState();
		store.selectDraftType("calle-inundada");
		store.setLocationError("timeout");
		const nonce = useMarkerPlacementStore.getState().locateNonce;
		store.requestLocation();
		const state = useMarkerPlacementStore.getState();
		expect(state.locateNonce).toBe(nonce + 1);
		expect(state.locationError).toBeNull();
	});
});
