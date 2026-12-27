import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import IconClose from "~icons/material-symbols/close-rounded";
import IconPhoneInTalk from "~icons/material-symbols/phone-in-talk-rounded";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { DesktopSidebar } from "@/components/layout/DesktopSidebar";
import { EmergencyContactsList } from "@/components/layout/EmergencyContacts";
import { SettingsContent } from "@/components/layout/SettingsPopover";
import {
	type MobileTab,
	MobileBottomBar,
} from "@/components/layout/MobileBottomBar";
import {
	MOBILE_DRAWER_CONTENT_CLASS,
	MOBILE_DRAWER_CONTENT_STYLE,
} from "@/components/layout/mobile-drawer";
import { EdgeIndicatorsOverlay } from "@/features/hydrometry/components/EdgeIndicatorsOverlay";
import { StationDetailDrawer } from "@/features/hydrometry/components/StationDetailDrawer";
import { StationMarkersOverlay } from "@/features/hydrometry/components/StationMarkersOverlay";
import { RiverLevelsList } from "@/features/hydrometry/components/RiverLevelsPanel";
import { PilcomayoLevelWidget } from "@/features/hydrometry/components/PilcomayoLevelWidget";
import {
	DEFAULT_EDGE_CLAMP_PADDING,
	DEFAULT_HORIZONTAL_EDGE_MIN_GAP,
	DEFAULT_VERTICAL_EDGE_MIN_GAP,
	type HudExclusionRect,
	partitionStationsByViewport,
	resolveDefaultTopLeftHudExclusion,
} from "@/features/hydrometry/hydrometry.geometry";
import {
	createHydrometryLayerDefinition,
	HYDROMETRY_CIRCLE_LAYER_ID,
	HYDROMETRY_LAYER_ID,
	stationsToFeatureCollection,
} from "@/features/hydrometry/hydrometry.layers";
import {
	buildRiverLevelRows,
	HERO_STATION_ID,
} from "@/features/hydrometry/river-levels";
import { useHydrometrySnapshot } from "@/features/hydrometry/use-hydrometry-snapshot";
import {
	useWeatherSnapshot,
	WeatherCitiesContent,
} from "@/features/weather";
import { MapInfoContent } from "@/features/map/components/MapInfoPopover";
import { useMapStore, useMapLayerVisibilityStore } from "@/features/map";
import { useMarkerPlacementStore } from "@/features/markers";
import { useIsCompactViewport } from "@/lib/use-media-query";
import { useOnlineStatus } from "@/lib/use-online-status";
import {
	type DesktopSidebarSection,
	useDesktopSidebarStore,
} from "@/stores/desktop-sidebar.store";
import {
	FONT_SIZE_SCALE,
	useFontSizeStore,
} from "@/stores/font-size.store";
import {
	getHighestAlertSeverity,
	type HydrometryStationSnapshot,
	type RiverId,
	type WeatherCityId,
} from "../../../../shared/api";

export function HydrometryMapOverlay() {
	const { data: snapshot, isLoading, isError, error } = useHydrometrySnapshot();
	const weatherQuery = useWeatherSnapshot();
	const isOnline = useOnlineStatus();
	const isCompact = useIsCompactViewport();
	const [measuredHudRect, setMeasuredHudRect] =
		useState<HudExclusionRect | null>(null);
	const activeDesktopSection = useDesktopSidebarStore(
		(state) => state.activeSection,
	);
	const setActiveDesktopSection = useDesktopSidebarStore(
		(state) => state.setActiveSection,
	);
	const toggleDesktopSection = useDesktopSidebarStore(
		(state) => state.toggleSection,
	);
	const [activeMobileTab, setActiveMobileTab] = useState<MobileTab | null>(null);
	const [activeRiver, setActiveRiver] = useState<RiverId>("paraguay");
	const [activeWeatherCity, setActiveWeatherCity] =
		useState<WeatherCityId>("clorinda");
	const desktopRailRef = useRef<HTMLDivElement | null>(null);

	const weatherCities = useMemo(
		() => weatherQuery.data?.cities ?? [],
		[weatherQuery.data?.cities],
	);
	const highestWeatherAlertSeverity = useMemo(
		() =>
			getHighestAlertSeverity(weatherCities.flatMap((city) => city.alerts)),
		[weatherCities],
	);
	const hasWeatherAlert = highestWeatherAlertSeverity !== null;

	const [prevIsCompact, setPrevIsCompact] = useState(isCompact);
	if (prevIsCompact !== isCompact) {
		setPrevIsCompact(isCompact);
		if (!isCompact) {
			setActiveMobileTab(null);
		}
	}

	const isPlacingMarker = useMarkerPlacementStore((state) => state.isPlacing);
	const togglePlacingMarker = useMarkerPlacementStore(
		(state) => state.togglePlacing,
	);
	const clearMarkerDraft = useMarkerPlacementStore((state) => state.clearDraft);
	const isDesktopDrawerOpen = isPlacingMarker || activeDesktopSection !== null;
	const isPanelExpanded = isDesktopDrawerOpen;
	const center = useMapStore((state) => state.center);
	const zoom = useMapStore((state) => state.zoom);
	const bearing = useMapStore((state) => state.bearing);
	const bounds = useMapStore((state) => state.bounds);
	const containerSize = useMapStore((state) => state.containerSize);
	const selectedFeature = useMapStore((state) => state.selectedFeature);
	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);
	const updateGeoJsonData = useMapStore((state) => state.updateGeoJsonData);
	const setLayerVisibility = useMapStore((state) => state.setLayerVisibility);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);
	const hydrometryVisible = useMapLayerVisibilityStore(
		(state) => state.hydrometryStations,
	);
	const fontSize = useFontSizeStore((state) => state.fontSize);
	const fontScale = FONT_SIZE_SCALE[fontSize];

	useEffect(() => {
		registerLayer(
			createHydrometryLayerDefinition([], {
				visible:
					useMapLayerVisibilityStore.getState().hydrometryStations,
			}),
		);
		return () => {
			unregisterLayer(HYDROMETRY_LAYER_ID);
		};
	}, [registerLayer, unregisterLayer]);

	useEffect(() => {
		setLayerVisibility(HYDROMETRY_LAYER_ID, hydrometryVisible);
	}, [hydrometryVisible, setLayerVisibility]);

	const stations = useMemo(
		() => snapshot?.stations ?? [],
		[snapshot?.stations],
	);

	useEffect(() => {
		updateGeoJsonData(
			HYDROMETRY_LAYER_ID,
			stationsToFeatureCollection(stations),
		);
	}, [stations, updateGeoJsonData]);

	const stationsById = useMemo(() => {
		const map = new Map<string, HydrometryStationSnapshot>();
		for (const station of stations) {
			map.set(station.id, station);
		}
		return map;
	}, [stations]);

	const selectedStationId =
		selectedFeature?.layerId === HYDROMETRY_LAYER_ID &&
		typeof selectedFeature.properties.stationId === "string"
			? selectedFeature.properties.stationId
			: null;

	const selectedStation = selectedStationId
		? (stationsById.get(selectedStationId) ?? null)
		: null;

	const proxySourceStationName = selectedStation?.proxySourceStationId
		? (stationsById.get(selectedStation.proxySourceStationId)?.name ?? null)
		: null;

	const handleSelectStation = useCallback(
		(stationId: string) => {
			const station = stationsById.get(stationId);
			if (!station) {
				return;
			}
			setSelectedFeature({
				layerId: HYDROMETRY_LAYER_ID,
				mapLayerId: HYDROMETRY_CIRCLE_LAYER_ID,
				lngLat: [station.coordinates[0], station.coordinates[1]],
				properties: {
					stationId: station.id,
				},
				featureId: station.id,
			});
		},
		[setSelectedFeature, stationsById],
	);

	const handleCloseDrawer = useCallback(() => {
		setSelectedFeature(null);
	}, [setSelectedFeature]);

	const handleAddMarker = useCallback(() => {
		setActiveMobileTab(null);
		setSelectedFeature(null);
		togglePlacingMarker();
	}, [setSelectedFeature, togglePlacingMarker]);

	const handleSelectMobileTab = useCallback((tab: MobileTab) => {
		setActiveMobileTab((prev) => (prev === tab ? null : tab));
	}, []);

	const handleToggleDesktopSection = useCallback(
		(section: DesktopSidebarSection) => {
			if (isPlacingMarker) {
				clearMarkerDraft();
				setActiveDesktopSection(section);
				return;
			}
			toggleDesktopSection(section);
		},
		[
			clearMarkerDraft,
			isPlacingMarker,
			setActiveDesktopSection,
			toggleDesktopSection,
		],
	);

	const handleSelectStationFromLevels = useCallback(
		(stationId: string) => {
			setActiveMobileTab(null);
			handleSelectStation(stationId);
		},
		[handleSelectStation],
	);

	const handleHudBoundsChange = useCallback((nextRect: HudExclusionRect | null) => {
		setMeasuredHudRect((prev) => {
			if (nextRect === null) {
				return prev === null ? prev : null;
			}
			if (
				prev !== null &&
				prev.left === nextRect.left &&
				prev.top === nextRect.top &&
				prev.right === nextRect.right &&
				prev.bottom === nextRect.bottom
			) {
				return prev;
			}
			return nextRect;
		});
	}, []);

	useEffect(() => {
		if (isCompact) {
			return;
		}
		const rail = desktopRailRef.current;
		if (!rail) {
			return;
		}
		const reportRailBounds = () => {
			const rect = rail.getBoundingClientRect();
			const viewportWidth =
				typeof window === "undefined" ? 1024 : window.innerWidth;
			const maxSidebarWidth = Math.max(560, viewportWidth - 120);
			const looksLikeMeasuredPanel =
				Number.isFinite(rect.width) &&
				Number.isFinite(rect.height) &&
				rect.width > 0 &&
				rect.width < viewportWidth &&
				rect.width <= maxSidebarWidth &&
				rect.height > 0;
			if (looksLikeMeasuredPanel) {
				handleHudBoundsChange({
					left: Math.max(0, Math.floor(rect.left)),
					top: Math.max(0, Math.floor(rect.top)),
					right: Math.ceil(rect.right),
					bottom: Math.ceil(rect.bottom),
				});
			} else {
				handleHudBoundsChange(null);
			}
		};
		reportRailBounds();
		let observer: ResizeObserver | null = null;
		if (typeof ResizeObserver !== "undefined") {
			observer = new ResizeObserver(reportRailBounds);
			observer.observe(rail);
		}
		window.addEventListener("resize", reportRailBounds);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", reportRailBounds);
		};
	}, [
		activeDesktopSection,
		activeRiver,
		activeWeatherCity,
		handleHudBoundsChange,
		isCompact,
		isError,
		isLoading,
		isPlacingMarker,
		weatherCities.length,
	]);

	const effectiveHudExclusion = useMemo(() => {
		if (isCompact) {
			const { width, height } = containerSize;
			if (width > 0 && height > 0) {
				return {
					left: 0,
					top: Math.max(0, height - 88 * fontScale),
					right: width,
					bottom: height,
				};
			}
			return resolveDefaultTopLeftHudExclusion(
				containerSize,
				isPanelExpanded,
				fontScale,
			);
		}
		if (measuredHudRect) {
			return measuredHudRect;
		}
		if (containerSize.width >= 640 && containerSize.height > 0) {
			return {
				left: 0,
				top: 0,
				right: Math.min(
					containerSize.width - 120,
					(isDesktopDrawerOpen ? 440 : 72) * fontScale,
				),
				bottom: containerSize.height,
			};
		}
		return resolveDefaultTopLeftHudExclusion(
			containerSize,
			isPanelExpanded,
			fontScale,
		);
	}, [
		containerSize,
		fontScale,
		isCompact,
		isDesktopDrawerOpen,
		isPanelExpanded,
		measuredHudRect,
	]);

	const showDesktopPilcomayoWidget =
		hydrometryVisible &&
		!isCompact &&
		!isPlacingMarker &&
		activeDesktopSection !== "levels";

	const hudExclusionRects = useMemo<HudExclusionRect[]>(() => {
		const rects = [effectiveHudExclusion];
		if (
			showDesktopPilcomayoWidget &&
			containerSize.width >= 640 &&
			containerSize.height > 0
		) {
			const widgetLeft = effectiveHudExclusion.right;
			const widgetRight = Math.min(
				containerSize.width,
				widgetLeft + Math.ceil(200 * fontScale) + 16,
			);
			if (widgetRight > widgetLeft) {
				rects.push({
					left: widgetLeft,
					top: Math.max(0, containerSize.height - 96 * fontScale),
					right: widgetRight,
					bottom: containerSize.height,
				});
			}
		}
		return rects;
	}, [
		containerSize.height,
		containerSize.width,
		effectiveHudExclusion,
		fontScale,
		showDesktopPilcomayoWidget,
	]);

	const [animateEdgePositions, setAnimateEdgePositions] = useState(false);
	const layoutKey = `${isDesktopDrawerOpen ? 1 : 0}:${showDesktopPilcomayoWidget ? 1 : 0}`;
	const [prevLayoutKey, setPrevLayoutKey] = useState(layoutKey);
	if (prevLayoutKey !== layoutKey) {
		setPrevLayoutKey(layoutKey);
		setAnimateEdgePositions(true);
	}

	useEffect(() => {
		if (!animateEdgePositions) {
			return;
		}
		const timer = window.setTimeout(() => {
			setAnimateEdgePositions(false);
		}, 380);
		return () => window.clearTimeout(timer);
	}, [animateEdgePositions]);

	const partitioned = useMemo(
		() =>
			partitionStationsByViewport(
				stations,
				{ center, zoom, bearing, bounds, containerSize },
				{
					exclusionRects: hudExclusionRects,
					padding: {
						top: DEFAULT_EDGE_CLAMP_PADDING.top * fontScale,
						right: DEFAULT_EDGE_CLAMP_PADDING.right * fontScale,
						bottom: DEFAULT_EDGE_CLAMP_PADDING.bottom * fontScale,
						left: DEFAULT_EDGE_CLAMP_PADDING.left * fontScale,
					},
					horizontalMinGap:
						DEFAULT_HORIZONTAL_EDGE_MIN_GAP * fontScale,
					verticalMinGap: DEFAULT_VERTICAL_EDGE_MIN_GAP * fontScale,
					horizontalHalfWidth: 72 * fontScale,
					verticalHalfHeight: 42 * fontScale,
				},
			),
		[
			bearing,
			bounds,
			center,
			containerSize,
			fontScale,
			hudExclusionRects,
			stations,
			zoom,
		],
	);

	const visibleStationIds = useMemo(
		() => new Set(partitioned.inBounds.map((point) => point.station.id)),
		[partitioned.inBounds],
	);

	const puertoPilcomayoRow = useMemo(() => {
		const sections = buildRiverLevelRows({
			stations,
			upstreamTrends: snapshot?.upstreamTrends ?? [],
			visibleStationIds: null,
		});
		return (
			sections
				.flatMap((section) => section.rows)
				.find((row) => row.station.id === HERO_STATION_ID) ?? null
		);
	}, [snapshot?.upstreamTrends, stations]);

	const showOfflineNotice = !isOnline || (isError && Boolean(snapshot));

	return (
		<>
			{showOfflineNotice && (
				<div
					role="status"
					data-testid="hydrometry-offline-notice"
					className="pointer-events-none absolute top-4 left-1/2 z-50 -translate-x-1/2 rounded-full border border-amber-600/50 bg-amber-500/20 px-3 py-1.5 text-center text-xs font-medium text-amber-950 shadow-sm sm:left-[calc(var(--desktop-sidebar-offset,0px)+(100vw-var(--desktop-sidebar-offset,0px))/2)] dark:border-amber-400/60 dark:bg-amber-500/25 dark:text-amber-100"
				>
					{!isOnline
						? "Sin conexión: mostrando los últimos datos guardados."
						: "No se pudo actualizar: mostrando los últimos datos guardados."}
				</div>
			)}
			{hydrometryVisible && (
				<StationMarkersOverlay
					stations={partitioned.inBounds}
					selectedStationId={selectedStationId}
					onSelectStation={handleSelectStation}
					viewportSize={partitioned.effectiveSize}
					compact={isCompact}
					fontScale={fontScale}
				/>
			)}

			{hydrometryVisible && !isCompact && (
				<EdgeIndicatorsOverlay
					indicators={partitioned.outOfBounds}
					selectedStationId={selectedStationId}
					onSelectStation={handleSelectStation}
					animatePositions={animateEdgePositions}
				/>
			)}

			{(hydrometryVisible && isCompact) || showDesktopPilcomayoWidget ? (
				<PilcomayoLevelWidget
					row={puertoPilcomayoRow}
					isLoading={isLoading}
					compact={isCompact}
					onSelectStation={handleSelectStationFromLevels}
				/>
			) : null}

			{isCompact ? (
				<>
					{selectedFeature === null && (
						<MobileBottomBar
							activeTab={activeMobileTab}
							onSelectTab={handleSelectMobileTab}
							onAddPoint={handleAddMarker}
							isAddingPoint={isPlacingMarker}
							hasWeatherAlert={hasWeatherAlert}
							weatherAlertSeverity={highestWeatherAlertSeverity}
						/>
					)}

					<Drawer
						open={activeMobileTab === "levels"}
						onOpenChange={(open) => {
							if (!open) {
								setActiveMobileTab(null);
							}
						}}
						swipeDirection="down"
						showSwipeHandle
						modal={true}
					>
						<DrawerContent
							className={MOBILE_DRAWER_CONTENT_CLASS}
							style={MOBILE_DRAWER_CONTENT_STYLE}
						>
							{activeMobileTab === "levels" && (
								<>
									<DrawerHeader className="flex shrink-0 flex-row items-start justify-between gap-3 px-4 pt-3 pb-1.5 text-left">
										<div className="min-w-0 flex-1 space-y-1 text-left">
											<DrawerTitle className="text-base font-semibold text-balance text-foreground">
												Niveles del río
											</DrawerTitle>
											<DrawerDescription className="sr-only">
												Todos los puntos donde se mide · de río arriba
												hacia río abajo
											</DrawerDescription>
										</div>
										<DrawerClose
											render={
												<Button
													type="button"
													variant="ghost"
													size="icon"
													aria-label="Cerrar niveles"
													className="size-11 shrink-0 touch-manipulation rounded-xl"
												/>
											}
										>
											<IconClose className="size-5" aria-hidden="true" />
										</DrawerClose>
									</DrawerHeader>
									<div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 pt-1.5 pb-4">
										<RiverLevelsList
											upstreamTrends={snapshot?.upstreamTrends ?? []}
											referenceLevels={snapshot?.referenceLevels ?? []}
											stations={stations}
											isLoading={isLoading}
											isError={isError}
											errorMessage={
												error instanceof Error ? error.message : null
											}
											lastSuccessfulSyncAt={snapshot?.lastSuccessfulSyncAt ?? null}
											onSelectStation={handleSelectStationFromLevels}
											compact
											visibleStationIds={visibleStationIds}
											activeRiver={activeRiver}
											onActiveRiverChange={setActiveRiver}
										/>
									</div>
									<div
										aria-hidden="true"
										className="h-(--mobile-drawer-bottom-clearance) shrink-0"
									/>
								</>
							)}
						</DrawerContent>
					</Drawer>

					<Drawer
						open={activeMobileTab === "weather"}
						onOpenChange={(open) => {
							if (!open) {
								setActiveMobileTab(null);
							}
						}}
						swipeDirection="down"
						showSwipeHandle
						modal={true}
					>
						<DrawerContent
							className={MOBILE_DRAWER_CONTENT_CLASS}
							style={MOBILE_DRAWER_CONTENT_STYLE}
						>
							{activeMobileTab === "weather" && (
								<>
									<DrawerHeader className="flex shrink-0 flex-row items-start justify-between gap-3 px-4 pt-3 pb-1.5 text-left">
										<div className="min-w-0 flex-1 space-y-1 text-left">
											<DrawerTitle className="text-base font-semibold text-balance text-foreground">
												Meteorología
											</DrawerTitle>
											<DrawerDescription className="sr-only">
												Pronóstico, lluvias y alertas para Clorinda y Asunción
											</DrawerDescription>
										</div>
										<DrawerClose
											render={
												<Button
													type="button"
													variant="ghost"
													size="icon"
													aria-label="Cerrar meteorología"
													className="size-11 shrink-0 touch-manipulation rounded-xl"
												/>
											}
										>
											<IconClose className="size-5" aria-hidden="true" />
										</DrawerClose>
									</DrawerHeader>
									<div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 pt-1.5 pb-4">
										<WeatherCitiesContent
											cities={weatherCities}
											isLoading={weatherQuery.isLoading}
											isError={weatherQuery.isError}
											errorMessage={
												weatherQuery.error instanceof Error
													? weatherQuery.error.message
													: null
											}
											lastSuccessfulSyncAt={
												weatherQuery.data?.lastSuccessfulSyncAt ?? null
											}
											activeCity={activeWeatherCity}
											onActiveCityChange={setActiveWeatherCity}
											compact
										/>
									</div>
									<div
										aria-hidden="true"
										className="h-(--mobile-drawer-bottom-clearance) shrink-0"
									/>
								</>
							)}
						</DrawerContent>
					</Drawer>

					<Drawer
						open={activeMobileTab === "phones"}
						onOpenChange={(open) => {
							if (!open) {
								setActiveMobileTab(null);
							}
						}}
						swipeDirection="down"
						showSwipeHandle
						modal={true}
					>
						<DrawerContent
							className={MOBILE_DRAWER_CONTENT_CLASS}
							style={MOBILE_DRAWER_CONTENT_STYLE}
						>
							{activeMobileTab === "phones" && (
								<>
									<DrawerHeader className="flex shrink-0 flex-row items-start justify-between gap-3 px-4 pt-3 pb-1.5 text-left">
										<div className="min-w-0 flex-1 space-y-0.5 text-left">
											<DrawerTitle className="flex items-center gap-2 text-base font-semibold text-balance text-foreground">
												<IconPhoneInTalk
													className="size-5 shrink-0"
													aria-hidden="true"
												/>
												Teléfonos útiles
											</DrawerTitle>
											<DrawerDescription className="text-xs text-muted-foreground">
												Tocá{" "}
												<span className="inline-flex items-center align-[-0.2em]">
													<IconPhoneInTalk
														className="size-4"
														aria-hidden="true"
													/>
													<span className="sr-only">el teléfono</span>
												</span>{" "}
												para llamar al número principal. Si no atienden, tocá el +
												para ver los demás números.
											</DrawerDescription>
										</div>
										<DrawerClose
											render={
												<Button
													type="button"
													variant="ghost"
													size="icon"
													aria-label="Cerrar teléfonos útiles"
													className="size-11 shrink-0 touch-manipulation rounded-xl"
												/>
											}
										>
											<IconClose className="size-5" aria-hidden="true" />
										</DrawerClose>
									</DrawerHeader>
									<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1.5 pb-4">
										<EmergencyContactsList />
									</div>
									<div
										aria-hidden="true"
										className="h-(--mobile-drawer-bottom-clearance) shrink-0"
									/>
								</>
							)}
						</DrawerContent>
					</Drawer>
				</>
			) : (
				<DesktopSidebar
					sidebarRef={desktopRailRef}
					activeSection={activeDesktopSection}
					onSelectSection={setActiveDesktopSection}
					onToggleSection={handleToggleDesktopSection}
					onAddPoint={handleAddMarker}
					isAddingPoint={isPlacingMarker}
					hasWeatherAlert={hasWeatherAlert}
					weatherAlertSeverity={highestWeatherAlertSeverity}
					hasSelectedFeature={selectedFeature !== null}
					renderLevels={() => (
						<RiverLevelsList
							upstreamTrends={snapshot?.upstreamTrends ?? []}
							referenceLevels={snapshot?.referenceLevels ?? []}
							stations={stations}
							isLoading={isLoading}
							isError={isError}
							errorMessage={error instanceof Error ? error.message : null}
							lastSuccessfulSyncAt={snapshot?.lastSuccessfulSyncAt ?? null}
							onSelectStation={handleSelectStation}
							compact={false}
							visibleStationIds={visibleStationIds}
							activeRiver={activeRiver}
							onActiveRiverChange={setActiveRiver}
						/>
					)}
					renderWeather={() => (
						<WeatherCitiesContent
							cities={weatherCities}
							isLoading={weatherQuery.isLoading}
							isError={weatherQuery.isError}
							errorMessage={
								weatherQuery.error instanceof Error
									? weatherQuery.error.message
									: null
							}
							lastSuccessfulSyncAt={
								weatherQuery.data?.lastSuccessfulSyncAt ?? null
							}
							activeCity={activeWeatherCity}
							onActiveCityChange={setActiveWeatherCity}
						/>
					)}
					renderPhones={() => <EmergencyContactsList />}
					renderInfo={() => <MapInfoContent variant="drawer" />}
					renderSettings={() => <SettingsContent variant="drawer" />}
				/>
			)}

			<StationDetailDrawer
				station={selectedStation}
				referenceLevels={snapshot?.referenceLevels ?? []}
				proxySourceStationName={proxySourceStationName}
				onClose={handleCloseDrawer}
				compact={isCompact}
			/>
		</>
	);
}
