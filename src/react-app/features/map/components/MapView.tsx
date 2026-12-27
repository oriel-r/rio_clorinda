import {
	Map as MapLibreMapInstance,
	type MapLibreMap,
	type MapMouseEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import IconMap from "~icons/material-symbols/map-outline-rounded";
import {
	type BasemapFlavor,
	buildBasemapStyle,
	resolveBasemapFlavor,
} from "@/features/map/basemap-style";
import { MapControls } from "@/features/map/components/MapControls";
import { MapInfoPopover } from "@/features/map/components/MapInfoPopover";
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
import {
	computeMercatorViewportBounds,
	isValidViewportBounds,
	sanitizeCenter,
	sanitizeViewportSize,
	type ViewportSize,
} from "@/features/map/map.projection";
import { useMapStore } from "@/features/map/map.store";
import { ensurePmtilesProtocol } from "@/features/map/pmtiles-protocol";
import { getCurrentConnectionInfo } from "@/lib/use-constrained-connection";
import { useIsCompactViewport } from "@/lib/use-media-query";
import { useThemeStore } from "@/stores/theme.store";

function readContainerSize(container: HTMLElement | null): ViewportSize {
	if (!container) {
		return { width: 0, height: 0 };
	}
	const clientWidth = container.clientWidth;
	const clientHeight = container.clientHeight;
	if (
		Number.isFinite(clientWidth) &&
		clientWidth > 0 &&
		Number.isFinite(clientHeight) &&
		clientHeight > 0
	) {
		return { width: clientWidth, height: clientHeight };
	}
	if (typeof container.getBoundingClientRect === "function") {
		const rect = container.getBoundingClientRect();
		const width =
			Number.isFinite(rect.width) && rect.width > 0 ? rect.width : 0;
		const height =
			Number.isFinite(rect.height) && rect.height > 0 ? rect.height : 0;
		return { width, height };
	}
	return { width: 0, height: 0 };
}

function readMapViewportState(
	map: MapLibreMap | null,
	container: HTMLElement | null,
) {
	const containerSize = readContainerSize(container);
	const effectiveSize = sanitizeViewportSize(containerSize);
	const hasMeasuredContainer =
		containerSize.width > 0 && containerSize.height > 0;

	if (!map) {
		return {
			zoom: CLORINDA_DEFAULT_ZOOM,
			bearing: 0,
			center: CLORINDA_CENTER,
			containerSize,
			bounds: computeMercatorViewportBounds(
				CLORINDA_CENTER,
				CLORINDA_DEFAULT_ZOOM,
				0,
				effectiveSize,
			),
		};
	}

	const rawZoom =
		typeof map.getZoom === "function" ? map.getZoom() : CLORINDA_DEFAULT_ZOOM;
	const rawBearing =
		typeof map.getBearing === "function" ? map.getBearing() : 0;
	const zoom = Number.isFinite(rawZoom)
		? Math.round(rawZoom * 100) / 100
		: CLORINDA_DEFAULT_ZOOM;
	const bearing = Number.isFinite(rawBearing)
		? Math.round(rawBearing * 10) / 10
		: 0;

	const rawCenter =
		typeof map.getCenter === "function" ? map.getCenter() : null;
	const center = sanitizeCenter(
		rawCenter ? [rawCenter.lng, rawCenter.lat] : null,
		CLORINDA_CENTER,
	);

	let bounds = computeMercatorViewportBounds(
		center,
		zoom,
		bearing,
		effectiveSize,
	);

	if (hasMeasuredContainer && typeof map.getBounds === "function") {
		const mapBounds = map.getBounds();
		if (mapBounds) {
			const candidate = [
				mapBounds.getWest(),
				mapBounds.getSouth(),
				mapBounds.getEast(),
				mapBounds.getNorth(),
			];
			if (isValidViewportBounds(candidate)) {
				bounds = candidate;
			}
		}
	}

	return {
		zoom,
		bearing,
		center,
		containerSize,
		bounds,
	};
}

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
	const isCompact = useIsCompactViewport();
	const layers = useMapStore((state) => state.layers);
	const zoom = useMapStore((state) => state.zoom);
	const bearing = useMapStore((state) => state.bearing);
	const setViewportState = useMapStore((state) => state.setViewportState);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);
	const setReady = useMapStore((state) => state.setReady);
	const setError = useMapStore((state) => state.setError);

	const pmtilesUrl = config.pmtilesUrl;

	const syncViewport = useCallback(() => {
		setViewportState(readMapViewportState(mapRef.current, containerRef.current));
	}, [setViewportState]);

	const viewportTrailingRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);
	const viewportLastSyncRef = useRef(0);
	const mouseMoveTrailingRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);
	const mouseMoveLastRunRef = useRef(0);
	const pendingMouseMoveRef = useRef<{
		point: { x: number; y: number };
		lngLat: [number, number];
	} | null>(null);

	// Pan/zoom fire move events per animation frame; throttling store
	// updates to one per frame (leading + trailing) keeps overlays from
	// re-rendering at 60fps on low-end phones. moveend flushes the final
	// state synchronously.
	const scheduleViewportSync = useCallback(() => {
		const now = performance.now();
		const elapsed = now - viewportLastSyncRef.current;
		if (elapsed >= 16) {
			viewportLastSyncRef.current = now;
			syncViewport();
			return;
		}
		if (viewportTrailingRef.current !== null) {
			return;
		}
		viewportTrailingRef.current = setTimeout(() => {
			viewportTrailingRef.current = null;
			viewportLastSyncRef.current = performance.now();
			syncViewport();
		}, 16 - elapsed);
	}, [syncViewport]);

	const flushViewportSync = useCallback(() => {
		if (viewportTrailingRef.current !== null) {
			clearTimeout(viewportTrailingRef.current);
			viewportTrailingRef.current = null;
		}
		viewportLastSyncRef.current = performance.now();
		syncViewport();
	}, [syncViewport]);

	useEffect(
		() => () => {
			if (viewportTrailingRef.current !== null) {
				clearTimeout(viewportTrailingRef.current);
			}
			if (mouseMoveTrailingRef.current !== null) {
				clearTimeout(mouseMoveTrailingRef.current);
			}
			viewportTrailingRef.current = null;
			mouseMoveTrailingRef.current = null;
			pendingMouseMoveRef.current = null;
		},
		[],
	);

	useEffect(() => {
		const container = containerRef.current;
		syncViewport();

		if (!container) {
			return;
		}

		if (typeof ResizeObserver === "function") {
			const observer = new ResizeObserver(() => {
				syncViewport();
			});
			observer.observe(container);
			return () => observer.disconnect();
		}

		if (typeof window !== "undefined") {
			window.addEventListener("resize", syncViewport);
			return () => window.removeEventListener("resize", syncViewport);
		}
	}, [syncViewport]);

	useEffect(() => {
		if (pmtilesUrl) {
			return;
		}
		setReady(false);
		syncViewport();
		if (!warnedMissingUrlRef.current) {
			warnedMissingUrlRef.current = true;
			console.warn(
				"[rio-clorinda] VITE_MAP_PMTILES_URL no está configurado. Revisá .env.example para conectar el archivo clorinda.pmtiles en R2.",
			);
		}
	}, [pmtilesUrl, setReady, syncViewport]);

	useEffect(() => {
		const container = containerRef.current;
		if (!container || !pmtilesUrl) {
			return;
		}

		ensurePmtilesProtocol(pmtilesUrl);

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
			...(getCurrentConnectionInfo().constrained
				? { pixelRatio: 1, fadeDuration: 0, maxTileCacheSize: 128 }
				: {}),
		});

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
			const interceptor = useMapStore.getState().mapClickInterceptor;
			if (interceptor) {
				interceptor([event.lngLat.lng, event.lngLat.lat]);
				return;
			}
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

		const runMouseMove = () => {
			const pending = pendingMouseMoveRef.current;
			pendingMouseMoveRef.current = null;
			if (!pending) {
				return;
			}
			const canvas = map.getCanvas();
			if (!canvas) {
				return;
			}
			if (useMapStore.getState().mapClickInterceptor) {
				canvas.style.cursor = "crosshair";
				return;
			}
			const definitions = Object.values(useMapStore.getState().layers);
			const interactiveMap = getInteractiveSubLayerMap(definitions);
			if (interactiveMap.size === 0) {
				canvas.style.cursor = "";
				return;
			}
			const features = map.queryRenderedFeatures(
				map.project(pending.lngLat),
				{
					layers: Array.from(interactiveMap.keys()),
				},
			);
			canvas.style.cursor = features.length > 0 ? "pointer" : "";
		};

		const handleMouseMove = (event: MapMouseEvent) => {
			// The hover cursor is meaningless on touch devices, where pan
			// gestures fire mousemove too; skip the hit-test entirely there.
			if (
				typeof window !== "undefined" &&
				typeof window.matchMedia === "function" &&
				!window.matchMedia("(pointer: fine)").matches
			) {
				return;
			}
			pendingMouseMoveRef.current = {
				point: { x: event.point.x, y: event.point.y },
				lngLat: [event.lngLat.lng, event.lngLat.lat],
			};
			const now = performance.now();
			const elapsed = now - mouseMoveLastRunRef.current;
			if (elapsed >= 16) {
				mouseMoveLastRunRef.current = now;
				runMouseMove();
				return;
			}
			if (mouseMoveTrailingRef.current !== null) {
				return;
			}
			mouseMoveTrailingRef.current = setTimeout(() => {
				mouseMoveTrailingRef.current = null;
				mouseMoveLastRunRef.current = performance.now();
				runMouseMove();
			}, 16 - elapsed);
		};

		const handleError = (event: { error?: unknown }) => {
			const message =
				event.error instanceof Error
					? event.error.message
					: "Error al cargar el mapa";
			setError(message);
		};

		map.on("style.load", handleStyleLoad);
		map.on("move", scheduleViewportSync);
		map.on("zoom", scheduleViewportSync);
		map.on("rotate", scheduleViewportSync);
		map.on("resize", scheduleViewportSync);
		map.on("moveend", flushViewportSync);
		map.on("click", handleClick);
		map.on("mousemove", handleMouseMove);
		map.on("error", handleError);

		mapRef.current = map;
		useMapStore.getState().setMap(map);
		syncViewport();

		return () => {
			map.off("style.load", handleStyleLoad);
			map.off("move", scheduleViewportSync);
			map.off("zoom", scheduleViewportSync);
			map.off("rotate", scheduleViewportSync);
			map.off("resize", scheduleViewportSync);
			map.off("moveend", flushViewportSync);
			map.off("click", handleClick);
			map.off("mousemove", handleMouseMove);
			map.off("error", handleError);
			map.remove();
			mapRef.current = null;
			useMapStore.getState().setMap(null);
			styleLoadedRef.current = false;
			appliedFlavorRef.current = null;
			trackedLayersRef.current = createTrackedCustomLayerIds();
			setReady(false);
		};
	}, [
		config.glyphsUrl,
		config.spriteBaseUrl,
		flushViewportSync,
		pmtilesUrl,
		scheduleViewportSync,
		setError,
		setReady,
		setSelectedFeature,
		syncViewport,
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
					<div className="rounded-2xl bg-surface-tint p-4 text-muted-foreground">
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
			{isCompact && <MapInfoPopover />}
		</div>
	);
}
