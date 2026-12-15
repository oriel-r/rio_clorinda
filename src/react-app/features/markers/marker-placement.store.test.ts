import { beforeEach, describe, expect, it } from "vitest";
import { useMarkerPlacementStore } from "./marker-placement.store";

describe("useMarkerPlacementStore", () => {
	beforeEach(() => useMarkerPlacementStore.setState({ isPlacing: false }));

	it("toggles and sets placement mode", () => {
		const { togglePlacing, setPlacing } = useMarkerPlacementStore.getState();
		togglePlacing();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);
		setPlacing(false);
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);
	});
});
