import { create } from "zustand";
import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
	SelectedMapFeature,
} from "@/features/map/layers.types";
import { CLORINDA_DEFAULT_ZOOM } from "@/features/map/map.config";

export interface MapViewportState {
	zoom: number;
	bearing: number;
}

interface MapStoreState {
	layers: Record<string, CustomMapLayerDefinition>;
	selectedFeature: SelectedMapFeature | null;
	isReady: boolean;
	zoom: number;
	bearing: number;
	error: string | null;
	registerLayer: (definition: CustomMapLayerDefinition) => void;
	unregisterLayer: (layerId: string) => void;
	updateGeoJsonData: (layerId: string, data: GeoJsonSourceData) => void;
	setLayerVisibility: (layerId: string, visible: boolean) => void;
	toggleLayerVisibility: (layerId: string) => void;
	setLayerOpacity: (layerId: string, opacity: number) => void;
	setSelectedFeature: (feature: SelectedMapFeature | null) => void;
	setViewportState: (viewport: MapViewportState) => void;
	setReady: (isReady: boolean) => void;
	setError: (error: string | null) => void;
	reset: () => void;
}

function clampOpacity(opacity: number): number {
	if (!Number.isFinite(opacity)) {
		return 1;
	}
	return Math.min(1, Math.max(0, opacity));
}

const INITIAL_STATE = {
	layers: {} as Record<string, CustomMapLayerDefinition>,
	selectedFeature: null as SelectedMapFeature | null,
	isReady: false,
	zoom: CLORINDA_DEFAULT_ZOOM,
	bearing: 0,
	error: null as string | null,
};

export const useMapStore = create<MapStoreState>((set) => ({
	...INITIAL_STATE,
	registerLayer: (definition) =>
		set((state) => ({
			layers: {
				...state.layers,
				[definition.id]: definition,
			},
		})),
	unregisterLayer: (layerId) =>
		set((state) => {
			if (!(layerId in state.layers)) {
				return state;
			}
			const nextLayers = { ...state.layers };
			delete nextLayers[layerId];
			const nextSelected =
				state.selectedFeature?.layerId === layerId
					? null
					: state.selectedFeature;
			return {
				layers: nextLayers,
				selectedFeature: nextSelected,
			};
		}),
	updateGeoJsonData: (layerId, data) =>
		set((state) => {
			const existing = state.layers[layerId];
			if (!existing || existing.source.type !== "geojson") {
				return state;
			}
			return {
				layers: {
					...state.layers,
					[layerId]: {
						...existing,
						source: {
							...existing.source,
							data,
						},
					},
				},
			};
		}),
	setLayerVisibility: (layerId, visible) =>
		set((state) => {
			const existing = state.layers[layerId];
			if (!existing || existing.visible === visible) {
				return state;
			}
			return {
				layers: {
					...state.layers,
					[layerId]: {
						...existing,
						visible,
					},
				},
				selectedFeature:
					!visible && state.selectedFeature?.layerId === layerId
						? null
						: state.selectedFeature,
			};
		}),
	toggleLayerVisibility: (layerId) =>
		set((state) => {
			const existing = state.layers[layerId];
			if (!existing) {
				return state;
			}
			const nextVisible = existing.visible === false;
			return {
				layers: {
					...state.layers,
					[layerId]: {
						...existing,
						visible: nextVisible,
					},
				},
				selectedFeature:
					!nextVisible && state.selectedFeature?.layerId === layerId
						? null
						: state.selectedFeature,
			};
		}),
	setLayerOpacity: (layerId, opacity) =>
		set((state) => {
			const existing = state.layers[layerId];
			if (!existing) {
				return state;
			}
			const clamped = clampOpacity(opacity);
			if (existing.opacity === clamped) {
				return state;
			}
			return {
				layers: {
					...state.layers,
					[layerId]: {
						...existing,
						opacity: clamped,
					},
				},
			};
		}),
	setSelectedFeature: (selectedFeature) => set({ selectedFeature }),
	setViewportState: ({ zoom, bearing }) =>
		set((state) => {
			if (state.zoom === zoom && state.bearing === bearing) {
				return state;
			}
			return { zoom, bearing };
		}),
	setReady: (isReady) => set({ isReady }),
	setError: (error) => set({ error }),
	reset: () => set({ ...INITIAL_STATE }),
}));
