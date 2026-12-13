import { create } from "zustand";

export type ThemeMode = "system" | "light" | "dark";

interface ThemeStore {
	theme: ThemeMode;
	setTheme: (theme: ThemeMode) => void;
	cycleTheme: () => void;
}

const THEME_ORDER: readonly ThemeMode[] = ["system", "light", "dark"];

export function resolveDarkMode(theme: ThemeMode): boolean {
	if (theme === "dark") {
		return true;
	}
	if (theme === "light") {
		return false;
	}
	if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
		return window.matchMedia("(prefers-color-scheme: dark)").matches;
	}
	return false;
}

export function applyTheme(theme: ThemeMode): void {
	if (typeof document === "undefined") {
		return;
	}
	const isDark = resolveDarkMode(theme);
	document.documentElement.classList.toggle("dark", isDark);
	document.documentElement.style.colorScheme = isDark ? "dark" : "light";
}

export const useThemeStore = create<ThemeStore>((set, get) => ({
	theme: "system",
	setTheme: (theme) => {
		applyTheme(theme);
		set({ theme });
	},
	cycleTheme: () => {
		const current = get().theme;
		const next = THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
		applyTheme(next);
		set({ theme: next });
	},
}));
