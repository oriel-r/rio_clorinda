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
	pumpingStations: boolean;
	evacuationCenters: boolean;
	roadClosures: boolean;
	markerTypes: MarkerTypeVisibility;
	setHydrometryVisible: (visible: boolean) => void;
	toggleHydrometryVisible: () => void;
	setPumpingStationsVisible: (visible: boolean) => void;
	setEvacuationCentersVisible: (visible: boolean) => void;
	setRoadClosuresVisible: (visible: boolean) => void;
	setMarkerTypeVisible: (type: MarkerType, visible: boolean) => void;
	toggleMarkerTypeVisible: (type: MarkerType) => void;
	resetLayerVisibility: () => void;
}

interface PersistedLayerVisibility {
	hydrometryStations: boolean;
	pumpingStations: boolean;
	evacuationCenters: boolean;
	roadClosures: boolean;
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

function sanitizeLayerFlag(value: unknown): boolean {
	return typeof value === "boolean" ? value : true;
}

export const useMapLayerVisibilityStore = create<LayerVisibilityState>()(
	persist(
		(set) => ({
			hydrometryStations: true,
			pumpingStations: true,
			evacuationCenters: true,
			roadClosures: true,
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
			setPumpingStationsVisible: (visible) =>
				set((state) =>
					state.pumpingStations === visible
						? state
						: { pumpingStations: visible },
				),
			setEvacuationCentersVisible: (visible) =>
				set((state) =>
					state.evacuationCenters === visible
						? state
						: { evacuationCenters: visible },
				),
			setRoadClosuresVisible: (visible) =>
				set((state) =>
					state.roadClosures === visible ? state : { roadClosures: visible },
				),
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
					pumpingStations: true,
					evacuationCenters: true,
					roadClosures: true,
					markerTypes: { ...DEFAULT_MARKER_TYPES },
				}),
		}),
		{
			name: MAP_LAYER_VISIBILITY_STORAGE_KEY,
			version: 1,
			partialize: (state): PersistedLayerVisibility => ({
				hydrometryStations: state.hydrometryStations,
				pumpingStations: state.pumpingStations,
				evacuationCenters: state.evacuationCenters,
				roadClosures: state.roadClosures,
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
					hydrometryStations: sanitizeLayerFlag(
						persisted?.hydrometryStations,
					),
					pumpingStations: sanitizeLayerFlag(persisted?.pumpingStations),
					evacuationCenters: sanitizeLayerFlag(persisted?.evacuationCenters),
					roadClosures: sanitizeLayerFlag(persisted?.roadClosures),
					markerTypes: sanitizeMarkerTypes(persisted?.markerTypes),
				};
			},
		},
	),
);
