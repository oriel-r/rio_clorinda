import type { Map as MapLibreMap } from "maplibre-gl";
import { create } from "zustand";
import type {
	CustomMapLayerDefinition,
	GeoJsonSourceData,
	SelectedMapFeature,
} from "@/features/map/layers.types";
import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
} from "@/features/map/map.config";
import {
	computeMercatorViewportBounds,
	DEFAULT_VIEWPORT_SIZE,
	isValidViewportBounds,
	sanitizeCenter,
	type ViewportBounds,
	type ViewportSize,
} from "@/features/map/map.projection";

export interface MapViewportState {
	zoom: number;
	bearing: number;
	center?: readonly [number, number];
	bounds?: ViewportBounds;
	containerSize?: ViewportSize;
}

export type MapClickInterceptor = (lngLat: [number, number]) => void;

interface MapStoreState {
	layers: Record<string, CustomMapLayerDefinition>;
	selectedFeature: SelectedMapFeature | null;
	isReady: boolean;
	zoom: number;
	bearing: number;
	center: readonly [number, number];
	bounds: ViewportBounds;
	containerSize: ViewportSize;
	error: string | null;
	map: MapLibreMap | null;
	mapClickInterceptor: MapClickInterceptor | null;
	setMap: (map: MapLibreMap | null) => void;
	setMapClickInterceptor: (interceptor: MapClickInterceptor | null) => void;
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

const INITIAL_BOUNDS: ViewportBounds = computeMercatorViewportBounds(
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
	0,
	DEFAULT_VIEWPORT_SIZE,
);

const INITIAL_STATE = {
	layers: {} as Record<string, CustomMapLayerDefinition>,
	selectedFeature: null as SelectedMapFeature | null,
	isReady: false,
	zoom: CLORINDA_DEFAULT_ZOOM,
	bearing: 0,
	center: CLORINDA_CENTER,
	bounds: INITIAL_BOUNDS,
	containerSize: { width: 0, height: 0 } as ViewportSize,
	error: null as string | null,
	map: null as MapLibreMap | null,
	mapClickInterceptor: null as MapClickInterceptor | null,
};

function sanitizeContainerSize(
	size: ViewportSize | undefined,
	fallback: ViewportSize,
): ViewportSize {
	if (
		size &&
		Number.isFinite(size.width) &&
		size.width >= 0 &&
		Number.isFinite(size.height) &&
		size.height >= 0
	) {
		return { width: size.width, height: size.height };
	}
	return fallback;
}

function areBoundsEqual(a: ViewportBounds, b: ViewportBounds): boolean {
	return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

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
	setViewportState: (viewport) =>
		set((state) => {
			const nextZoom = Number.isFinite(viewport.zoom)
				? viewport.zoom
				: state.zoom;
			const nextBearing = Number.isFinite(viewport.bearing)
				? viewport.bearing
				: state.bearing;
			const nextCenter = viewport.center
				? sanitizeCenter(viewport.center, state.center)
				: state.center;
			const nextContainerSize = sanitizeContainerSize(
				viewport.containerSize,
				state.containerSize,
			);
			const nextBounds = isValidViewportBounds(viewport.bounds)
				? viewport.bounds
				: computeMercatorViewportBounds(
						nextCenter,
						nextZoom,
						nextBearing,
						nextContainerSize,
					);

			if (
				state.zoom === nextZoom &&
				state.bearing === nextBearing &&
				state.center[0] === nextCenter[0] &&
				state.center[1] === nextCenter[1] &&
				state.containerSize.width === nextContainerSize.width &&
				state.containerSize.height === nextContainerSize.height &&
				areBoundsEqual(state.bounds, nextBounds)
			) {
				return state;
			}
			return {
				zoom: nextZoom,
				bearing: nextBearing,
				center: nextCenter,
				bounds: nextBounds,
				containerSize: nextContainerSize,
			};
		}),
	setMap: (map) => set({ map }),
	setMapClickInterceptor: (mapClickInterceptor) => set({ mapClickInterceptor }),
	setReady: (isReady) => set({ isReady }),
	setError: (error) => set({ error }),
	reset: () =>
		set({
			...INITIAL_STATE,
			containerSize: { ...INITIAL_STATE.containerSize },
		}),
}));
