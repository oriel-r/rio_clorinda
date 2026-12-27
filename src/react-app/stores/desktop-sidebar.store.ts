import { create } from "zustand";

export type DesktopSidebarSection =
	| "levels"
	| "weather"
	| "phones"
	| "info"
	| "settings";

interface DesktopSidebarState {
	activeSection: DesktopSidebarSection | null;
	setActiveSection: (section: DesktopSidebarSection | null) => void;
	toggleSection: (section: DesktopSidebarSection) => void;
	reset: () => void;
}

export const useDesktopSidebarStore = create<DesktopSidebarState>((set) => ({
	activeSection: "levels",
	setActiveSection: (section) => set({ activeSection: section }),
	toggleSection: (section) =>
		set((state) => ({
			activeSection: state.activeSection === section ? null : section,
		})),
	reset: () => set({ activeSection: "levels" }),
}));
