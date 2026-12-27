import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
	MARKER_TYPES,
	type MarkerType,
} from "../../../shared/markers";
import {
	SENTINEL_DEFAULT_OPACITY,
	SENTINEL_MAX_OPACITY,
	SENTINEL_MIN_OPACITY,
	type SentinelSensor,
} from "../../../shared/sentinel";

export const MAP_LAYER_VISIBILITY_STORAGE_KEY = "rio-clorinda:map-layers:v1";

export type MarkerTypeVisibility = Record<MarkerType, boolean>;
export type SelectedSentinelScanIds = Record<SentinelSensor, string | null>;

interface LayerVisibilityState {
	hydrometryStations: boolean;
	pumpingStations: boolean;
	evacuationCenters: boolean;
	roadClosures: boolean;
	markerTypes: MarkerTypeVisibility;
	sentinel2Override: boolean | null;
	sentinel1Override: boolean | null;
	sentinelOpacity: number;
	selectedSentinelScanIds: SelectedSentinelScanIds;
	setHydrometryVisible: (visible: boolean) => void;
	toggleHydrometryVisible: () => void;
	setPumpingStationsVisible: (visible: boolean) => void;
	setEvacuationCentersVisible: (visible: boolean) => void;
	setRoadClosuresVisible: (visible: boolean) => void;
	setMarkerTypeVisible: (type: MarkerType, visible: boolean) => void;
	toggleMarkerTypeVisible: (type: MarkerType) => void;
	setSentinelSensorVisible: (sensor: SentinelSensor, visible: boolean) => void;
	setSentinelOpacity: (opacity: number) => void;
	setSelectedSentinelScanId: (
		sensor: SentinelSensor,
		scanId: string | null,
	) => void;
	resetLayerVisibility: () => void;
}

interface PersistedLayerVisibility {
	hydrometryStations: boolean;
	pumpingStations: boolean;
	evacuationCenters: boolean;
	roadClosures: boolean;
	markerTypes: MarkerTypeVisibility;
	sentinel2Override: boolean | null;
	sentinel1Override: boolean | null;
	sentinelOpacity: number;
	selectedSentinelScanIds: SelectedSentinelScanIds;
}

const DEFAULT_SELECTED_SENTINEL_SCANS: SelectedSentinelScanIds = {
	"sentinel-2": null,
	"sentinel-1": null,
};

function sanitizeNullableBoolean(value: unknown): boolean | null {
	return typeof value === "boolean" ? value : null;
}

function sanitizeSentinelOpacity(value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return SENTINEL_DEFAULT_OPACITY;
	}
	return Math.min(SENTINEL_MAX_OPACITY, Math.max(SENTINEL_MIN_OPACITY, value));
}

function sanitizeSelectedSentinelScans(value: unknown): SelectedSentinelScanIds {
	if (!value || typeof value !== "object") {
		return { ...DEFAULT_SELECTED_SENTINEL_SCANS };
	}
	const record = value as Record<string, unknown>;
	return {
		"sentinel-2":
			typeof record["sentinel-2"] === "string" ? record["sentinel-2"] : null,
		"sentinel-1":
			typeof record["sentinel-1"] === "string" ? record["sentinel-1"] : null,
	};
}

export function resolveSentinelVisibility(
	state: Pick<
		LayerVisibilityState,
		"sentinel2Override" | "sentinel1Override"
	>,
	freshestSensor: SentinelSensor | null,
	constrained: boolean,
): Record<SentinelSensor, boolean> {
	const autoFor = (sensor: SentinelSensor): boolean =>
		!constrained && freshestSensor === sensor;
	return {
		"sentinel-2":
			state.sentinel2Override !== null
				? state.sentinel2Override
				: autoFor("sentinel-2"),
		"sentinel-1":
			state.sentinel1Override !== null
				? state.sentinel1Override
				: autoFor("sentinel-1"),
	};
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
			sentinel2Override: null,
			sentinel1Override: null,
			sentinelOpacity: SENTINEL_DEFAULT_OPACITY,
			selectedSentinelScanIds: { ...DEFAULT_SELECTED_SENTINEL_SCANS },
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
			setSentinelSensorVisible: (sensor, visible) =>
				set((state) => {
					if (sensor === "sentinel-2") {
						return state.sentinel2Override === visible
							? state
							: { sentinel2Override: visible };
					}
					return state.sentinel1Override === visible
						? state
						: { sentinel1Override: visible };
				}),
			setSentinelOpacity: (opacity) =>
				set((state) => {
					const sanitized = sanitizeSentinelOpacity(opacity);
					return state.sentinelOpacity === sanitized
						? state
						: { sentinelOpacity: sanitized };
				}),
			setSelectedSentinelScanId: (sensor, scanId) =>
				set((state) =>
					state.selectedSentinelScanIds[sensor] === scanId
						? state
						: {
								selectedSentinelScanIds: {
									...state.selectedSentinelScanIds,
									[sensor]: scanId,
								},
							},
				),
			resetLayerVisibility: () =>
				set({
					hydrometryStations: true,
					pumpingStations: true,
					evacuationCenters: true,
					roadClosures: true,
					markerTypes: { ...DEFAULT_MARKER_TYPES },
					sentinel2Override: null,
					sentinel1Override: null,
					sentinelOpacity: SENTINEL_DEFAULT_OPACITY,
					selectedSentinelScanIds: { ...DEFAULT_SELECTED_SENTINEL_SCANS },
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
				sentinel2Override: state.sentinel2Override,
				sentinel1Override: state.sentinel1Override,
				sentinelOpacity: state.sentinelOpacity,
				selectedSentinelScanIds: { ...state.selectedSentinelScanIds },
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
					sentinel2Override: sanitizeNullableBoolean(
						persisted?.sentinel2Override,
					),
					sentinel1Override: sanitizeNullableBoolean(
						persisted?.sentinel1Override,
					),
					sentinelOpacity: sanitizeSentinelOpacity(persisted?.sentinelOpacity),
					selectedSentinelScanIds: sanitizeSelectedSentinelScans(
						persisted?.selectedSentinelScanIds,
					),
				};
			},
		},
	),
);
