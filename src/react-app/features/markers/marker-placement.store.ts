import { create } from "zustand";

interface MarkerPlacementState {
	isPlacing: boolean;
	isLocatingUserLocation: boolean;
	locationError: string | null;
	setPlacing: (isPlacing: boolean) => void;
	setLocatingUserLocation: (isLocatingUserLocation: boolean) => void;
	setLocationError: (locationError: string | null) => void;
	togglePlacing: () => void;
}

export const useMarkerPlacementStore = create<MarkerPlacementState>((set) => ({
	isPlacing: false,
	isLocatingUserLocation: false,
	locationError: null,
	setPlacing: (isPlacing) =>
		set(
			isPlacing
				? { isPlacing: true, locationError: null }
				: {
						isPlacing: false,
						isLocatingUserLocation: false,
						locationError: null,
					},
		),
	setLocatingUserLocation: (isLocatingUserLocation) =>
		set({ isLocatingUserLocation }),
	setLocationError: (locationError) => set({ locationError }),
	togglePlacing: () =>
		set((state) =>
			state.isPlacing
				? {
						isPlacing: false,
						isLocatingUserLocation: false,
						locationError: null,
					}
				: { isPlacing: true, locationError: null },
		),
}));
