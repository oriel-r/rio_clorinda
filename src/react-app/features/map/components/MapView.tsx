import {
	AttributionControl,
	Map as MapLibreMapInstance,
	type MapLibreMap,
	type MapMouseEvent,
} from "maplibre-gl";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import IconMap from "~icons/material-symbols/map-outline-rounded";
import {
	type BasemapFlavor,
	buildBasemapStyle,
	resolveBasemapFlavor,
} from "@/features/map/basemap-style";
import { MapControls } from "@/features/map/components/MapControls";
import {
	createTrackedCustomLayerIds,
	getInteractiveSubLayerMap,
	type MapSyncTarget,
	syncCustomLayersToMap,
} from "@/features/map/layer-sync";
import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_BOUNDS,
	CLORINDA_MAX_ZOOM,
	CLORINDA_MIN_ZOOM,
	DEFAULT_MAP_CONFIG,
	type MapRuntimeConfig,
} from "@/features/map/map.config";
import { useMapStore } from "@/features/map/map.store";
import { ensurePmtilesProtocol } from "@/features/map/pmtiles-protocol";
import { useThemeStore } from "@/stores/theme.store";

function subscribePrefersDark(onStoreChange: () => void): () => void {
	if (
		typeof window === "undefined" ||
		typeof window.matchMedia !== "function"
	) {
		return () => {};
	}
	const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
	mediaQuery.addEventListener("change", onStoreChange);
	return () => mediaQuery.removeEventListener("change", onStoreChange);
}

function getPrefersDarkSnapshot(): boolean {
	if (
		typeof window === "undefined" ||
		typeof window.matchMedia !== "function"
	) {
		return false;
	}
	return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function useResolvedBasemapFlavor(): BasemapFlavor {
	const theme = useThemeStore((state) => state.theme);
	const prefersDark = useSyncExternalStore(
		subscribePrefersDark,
		getPrefersDarkSnapshot,
		() => false,
	);

	if (theme === "dark") {
		return "dark";
	}
	if (theme === "light") {
		return "light";
	}
	return prefersDark ? "dark" : "light";
}

export interface MapViewProps {
	config?: MapRuntimeConfig;
}

export function MapView({ config = DEFAULT_MAP_CONFIG }: MapViewProps) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const mapRef = useRef<MapLibreMap | null>(null);
	const trackedLayersRef = useRef(createTrackedCustomLayerIds());
	const styleLoadedRef = useRef(false);
	const appliedFlavorRef = useRef<BasemapFlavor | null>(null);
	const warnedMissingUrlRef = useRef(false);

	const flavor = useResolvedBasemapFlavor();
	const layers = useMapStore((state) => state.layers);
	const zoom = useMapStore((state) => state.zoom);
	const bearing = useMapStore((state) => state.bearing);
	const setViewportState = useMapStore((state) => state.setViewportState);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);
	const setReady = useMapStore((state) => state.setReady);
	const setError = useMapStore((state) => state.setError);

	const pmtilesUrl = config.pmtilesUrl;

	useEffect(() => {
		if (pmtilesUrl) {
			return;
		}
		setReady(false);
		if (!warnedMissingUrlRef.current) {
			warnedMissingUrlRef.current = true;
			console.warn(
				"[rio-clorinda] VITE_MAP_PMTILES_URL no está configurado. Revisá .env.example para conectar el archivo clorinda.pmtiles en R2.",
			);
		}
	}, [pmtilesUrl, setReady]);

	useEffect(() => {
		const container = containerRef.current;
		if (!container || !pmtilesUrl) {
			return;
		}

		ensurePmtilesProtocol();

		const initialFlavor =
			appliedFlavorRef.current ??
			resolveBasemapFlavor(useThemeStore.getState().theme);
		appliedFlavorRef.current = initialFlavor;
		styleLoadedRef.current = false;
		trackedLayersRef.current = createTrackedCustomLayerIds();

		const map = new MapLibreMapInstance({
			container,
			style: buildBasemapStyle({
				pmtilesUrl,
				flavor: initialFlavor,
				glyphsUrl: config.glyphsUrl,
				spriteBaseUrl: config.spriteBaseUrl,
			}),
			center: [CLORINDA_CENTER[0], CLORINDA_CENTER[1]],
			zoom: CLORINDA_DEFAULT_ZOOM,
			minZoom: CLORINDA_MIN_ZOOM,
			maxZoom: CLORINDA_MAX_ZOOM,
			maxBounds: [
				[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
				[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
			],
			attributionControl: false,
			pitchWithRotate: false,
			dragRotate: true,
			touchZoomRotate: true,
		});

		map.addControl(
			new AttributionControl({ compact: true }),
			"bottom-left",
		);

		const syncViewport = () => {
			setViewportState({
				zoom: Math.round(map.getZoom() * 100) / 100,
				bearing: Math.round(map.getBearing() * 10) / 10,
			});
		};

		const handleStyleLoad = () => {
			styleLoadedRef.current = true;
			trackedLayersRef.current = createTrackedCustomLayerIds();
			const definitions = Object.values(useMapStore.getState().layers);
			syncCustomLayersToMap(
				map as unknown as MapSyncTarget,
				definitions,
				trackedLayersRef.current,
			);
			syncViewport();
			setError(null);
			setReady(true);
		};

		const handleClick = (event: MapMouseEvent) => {
			const definitions = Object.values(useMapStore.getState().layers);
			const interactiveMap = getInteractiveSubLayerMap(definitions);
			if (interactiveMap.size === 0) {
				return;
			}
			const features = map.queryRenderedFeatures(event.point, {
				layers: Array.from(interactiveMap.keys()),
			});
			const hit = features[0];
			if (!hit) {
				setSelectedFeature(null);
				return;
			}
			const mapLayerId = hit.layer.id;
			const layerId = interactiveMap.get(mapLayerId) ?? mapLayerId;
			setSelectedFeature({
				layerId,
				mapLayerId,
				lngLat: [event.lngLat.lng, event.lngLat.lat],
				properties: { ...(hit.properties ?? {}) },
				featureId: hit.id,
			});
		};

		const handleMouseMove = (event: MapMouseEvent) => {
			const canvas = map.getCanvas();
			if (!canvas) {
				return;
			}
			const definitions = Object.values(useMapStore.getState().layers);
			const interactiveMap = getInteractiveSubLayerMap(definitions);
			if (interactiveMap.size === 0) {
				canvas.style.cursor = "";
				return;
			}
			const features = map.queryRenderedFeatures(event.point, {
				layers: Array.from(interactiveMap.keys()),
			});
			canvas.style.cursor = features.length > 0 ? "pointer" : "";
		};

		const handleError = (event: { error?: unknown }) => {
			const message =
				event.error instanceof Error
					? event.error.message
					: "Error al cargar el mapa";
			setError(message);
		};

		map.on("style.load", handleStyleLoad);
		map.on("move", syncViewport);
		map.on("zoom", syncViewport);
		map.on("rotate", syncViewport);
		map.on("click", handleClick);
		map.on("mousemove", handleMouseMove);
		map.on("error", handleError);

		mapRef.current = map;

		return () => {
			map.off("style.load", handleStyleLoad);
			map.off("move", syncViewport);
			map.off("zoom", syncViewport);
			map.off("rotate", syncViewport);
			map.off("click", handleClick);
			map.off("mousemove", handleMouseMove);
			map.off("error", handleError);
			map.remove();
			mapRef.current = null;
			styleLoadedRef.current = false;
			appliedFlavorRef.current = null;
			trackedLayersRef.current = createTrackedCustomLayerIds();
			setReady(false);
		};
	}, [
		config.glyphsUrl,
		config.spriteBaseUrl,
		pmtilesUrl,
		setError,
		setReady,
		setSelectedFeature,
		setViewportState,
	]);

	useEffect(() => {
		const map = mapRef.current;
		if (!map || !pmtilesUrl || appliedFlavorRef.current === flavor) {
			return;
		}
		appliedFlavorRef.current = flavor;
		styleLoadedRef.current = false;
		setReady(false);
		map.setStyle(
			buildBasemapStyle({
				pmtilesUrl,
				flavor,
				glyphsUrl: config.glyphsUrl,
				spriteBaseUrl: config.spriteBaseUrl,
			}),
		);
	}, [config.glyphsUrl, config.spriteBaseUrl, flavor, pmtilesUrl, setReady]);

	useEffect(() => {
		const map = mapRef.current;
		if (!map || !styleLoadedRef.current) {
			return;
		}
		syncCustomLayersToMap(
			map as unknown as MapSyncTarget,
			Object.values(layers),
			trackedLayersRef.current,
		);
	}, [layers]);

	const handleZoomIn = useCallback(() => {
		mapRef.current?.zoomIn({ duration: 200 });
	}, []);

	const handleZoomOut = useCallback(() => {
		mapRef.current?.zoomOut({ duration: 200 });
	}, []);

	const handleResetNorth = useCallback(() => {
		mapRef.current?.resetNorth({ duration: 250 });
	}, []);

	const handleRecenter = useCallback(() => {
		mapRef.current?.flyTo({
			center: [CLORINDA_CENTER[0], CLORINDA_CENTER[1]],
			zoom: CLORINDA_DEFAULT_ZOOM,
			bearing: 0,
			pitch: 0,
			duration: 450,
		});
	}, []);

	return (
		<div className="relative h-dvh w-full overflow-hidden bg-background">
			<div
				ref={containerRef}
				role="region"
				aria-label="Mapa de Clorinda y zona aledaña"
				tabIndex={0}
				className="h-full w-full outline-none"
			/>

			{!pmtilesUrl && (
				<div
					role="status"
					aria-label="Mapa sin configurar"
					className="pointer-events-none absolute inset-0 flex items-center justify-center"
				>
					<div className="rounded-2xl border border-border bg-muted/40 p-4 text-muted-foreground">
						<IconMap className="size-8" aria-hidden="true" />
					</div>
				</div>
			)}

			<MapControls
				hasMap={Boolean(pmtilesUrl)}
				zoom={zoom}
				bearing={bearing}
				onZoomIn={handleZoomIn}
				onZoomOut={handleZoomOut}
				onResetNorth={handleResetNorth}
				onRecenter={handleRecenter}
			/>
		</div>
	);
}
