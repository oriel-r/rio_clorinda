import { beforeEach, describe, expect, it } from "vitest";
import { useMarkerPlacementStore } from "./marker-placement.store";

describe("useMarkerPlacementStore", () => {
	beforeEach(() =>
		useMarkerPlacementStore.setState({
			isPlacing: false,
			isLocatingUserLocation: false,
			locationError: null,
		}),
	);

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
			isLocatingUserLocation: true,
			locationError: "error",
		});
		useMarkerPlacementStore.getState().setPlacing(false);
		expect(useMarkerPlacementStore.getState()).toMatchObject({
			isPlacing: false,
			isLocatingUserLocation: false,
			locationError: null,
		});

		useMarkerPlacementStore.setState({
			isPlacing: true,
			isLocatingUserLocation: true,
			locationError: "error",
		});
		useMarkerPlacementStore.getState().togglePlacing();
		expect(useMarkerPlacementStore.getState()).toMatchObject({
			isPlacing: false,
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
});
