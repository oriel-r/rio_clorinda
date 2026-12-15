import { create } from "zustand";
import { persist } from "zustand/middleware";

export type FontSizePreference = "small" | "normal" | "large";

export const FONT_SIZE_STORAGE_KEY = "rio-clorinda:font-size:v1";

export const FONT_SIZE_SCALE: Record<FontSizePreference, number> = {
	small: 1,
	normal: 1.125,
	large: 1.25,
};

const FONT_SIZE_PREFERENCES: readonly FontSizePreference[] = [
	"small",
	"normal",
	"large",
];

export const DEFAULT_FONT_SIZE_PREFERENCE: FontSizePreference = "normal";

interface FontSizeStore {
	fontSize: FontSizePreference;
	setFontSize: (fontSize: FontSizePreference) => void;
}

interface PersistedFontSize {
	fontSize: FontSizePreference;
}

export function isFontSizePreference(
	value: unknown,
): value is FontSizePreference {
	return (
		typeof value === "string" &&
		(FONT_SIZE_PREFERENCES as readonly string[]).includes(value)
	);
}

export function sanitizeFontSizePreference(
	value: unknown,
): FontSizePreference {
	return isFontSizePreference(value) ? value : DEFAULT_FONT_SIZE_PREFERENCE;
}

export function applyFontSizePreference(preference: FontSizePreference): void {
	if (typeof document === "undefined") {
		return;
	}
	document.documentElement.dataset.fontSize = preference;
}

export const useFontSizeStore = create<FontSizeStore>()(
	persist(
		(set) => ({
			fontSize: DEFAULT_FONT_SIZE_PREFERENCE,
			setFontSize: (fontSize) => {
				applyFontSizePreference(fontSize);
				set({ fontSize });
			},
		}),
		{
			name: FONT_SIZE_STORAGE_KEY,
			version: 1,
			partialize: (state): PersistedFontSize => ({
				fontSize: state.fontSize,
			}),
			merge: (persistedState, currentState) => {
				const persisted =
					persistedState &&
					typeof persistedState === "object"
						? (persistedState as Partial<PersistedFontSize>)
						: undefined;
				return {
					...currentState,
					fontSize: sanitizeFontSizePreference(persisted?.fontSize),
				};
			},
			onRehydrateStorage: () => (state) => {
				if (state) {
					applyFontSizePreference(state.fontSize);
				}
			},
		},
	),
);
