import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
	MARKER_TYPES,
	type MarkerType,
} from "../../../shared/markers";

export const MAP_LAYER_VISIBILITY_STORAGE_KEY = "rio-clorinda:map-layers:v1";

export type MarkerTypeVisibility = Record<MarkerType, boolean>;

interface LayerVisibilityState {
	hydrometryStations: boolean;
	markerTypes: MarkerTypeVisibility;
	setHydrometryVisible: (visible: boolean) => void;
	toggleHydrometryVisible: () => void;
	setMarkerTypeVisible: (type: MarkerType, visible: boolean) => void;
	toggleMarkerTypeVisible: (type: MarkerType) => void;
	resetLayerVisibility: () => void;
}

interface PersistedLayerVisibility {
	hydrometryStations: boolean;
	markerTypes: MarkerTypeVisibility;
}

function createDefaultMarkerTypeVisibility(): MarkerTypeVisibility {
	const visibility = {} as MarkerTypeVisibility;
	for (const type of MARKER_TYPES) {
		visibility[type] = true;
	}
	return visibility;
}

const DEFAULT_MARKER_TYPES: MarkerTypeVisibility =
	createDefaultMarkerTypeVisibility();

function sanitizeMarkerTypes(value: unknown): MarkerTypeVisibility {
	const sanitized = createDefaultMarkerTypeVisibility();
	if (!value || typeof value !== "object") {
		return sanitized;
	}
	const record = value as Record<string, unknown>;
	for (const type of MARKER_TYPES) {
		const entry = record[type];
		if (typeof entry === "boolean") {
			sanitized[type] = entry;
		}
	}
	return sanitized;
}

function sanitizeHydrometryStations(value: unknown): boolean {
	return typeof value === "boolean" ? value : true;
}

export const useMapLayerVisibilityStore = create<LayerVisibilityState>()(
	persist(
		(set) => ({
			hydrometryStations: true,
			markerTypes: { ...DEFAULT_MARKER_TYPES },
			setHydrometryVisible: (visible) =>
				set((state) =>
					state.hydrometryStations === visible
						? state
						: { hydrometryStations: visible },
				),
			toggleHydrometryVisible: () =>
				set((state) => ({
					hydrometryStations: !state.hydrometryStations,
				})),
			setMarkerTypeVisible: (type, visible) =>
				set((state) =>
					state.markerTypes[type] === visible
						? state
						: {
								markerTypes: {
									...state.markerTypes,
									[type]: visible,
								},
							},
				),
			toggleMarkerTypeVisible: (type) =>
				set((state) => ({
					markerTypes: {
						...state.markerTypes,
						[type]: !state.markerTypes[type],
					},
				})),
			resetLayerVisibility: () =>
				set({
					hydrometryStations: true,
					markerTypes: { ...DEFAULT_MARKER_TYPES },
				}),
		}),
		{
			name: MAP_LAYER_VISIBILITY_STORAGE_KEY,
			version: 1,
			partialize: (state): PersistedLayerVisibility => ({
				hydrometryStations: state.hydrometryStations,
				markerTypes: { ...state.markerTypes },
			}),
			merge: (persistedState, currentState) => {
				const persisted =
					persistedState &&
					typeof persistedState === "object"
						? (persistedState as Partial<PersistedLayerVisibility>)
						: undefined;
				return {
					...currentState,
					hydrometryStations: sanitizeHydrometryStations(
						persisted?.hydrometryStations,
					),
					markerTypes: sanitizeMarkerTypes(persisted?.markerTypes),
				};
			},
		},
	),
);
