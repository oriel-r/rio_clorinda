import { create } from "zustand";

interface MarkerPlacementState {
	isPlacing: boolean;
	setPlacing: (isPlacing: boolean) => void;
	togglePlacing: () => void;
}

export const useMarkerPlacementStore = create<MarkerPlacementState>((set) => ({
	isPlacing: false,
	setPlacing: (isPlacing) => set({ isPlacing }),
	togglePlacing: () => set((state) => ({ isPlacing: !state.isPlacing })),
}));
