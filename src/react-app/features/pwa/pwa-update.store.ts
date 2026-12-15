import { create } from "zustand";

interface PWAUpdateStore {
	updateReady: boolean;
	applyUpdate: (() => Promise<void>) | null;
	markUpdateReady: (applyUpdate: () => Promise<void>) => void;
	clearUpdateReady: () => void;
}

export const usePWAUpdateStore = create<PWAUpdateStore>((set) => ({
	updateReady: false,
	applyUpdate: null,
	markUpdateReady: (applyUpdate) => {
		set({ updateReady: true, applyUpdate });
	},
	clearUpdateReady: () => {
		set({ updateReady: false, applyUpdate: null });
	},
}));
