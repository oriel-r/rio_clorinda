export {
	BASEMAP_ATTRIBUTION,
	BASEMAP_SOURCE_ID,
	type BasemapFlavor,
	type BuildBasemapStyleOptions,
	buildBasemapStyle,
	findFirstLabelLayerId,
	type MapLayerSpecification,
	type MapStyleSpecification,
	resolveBasemapFlavor,
} from "@/features/map/basemap-style";
export {
	MapControls,
	type MapControlsProps,
} from "@/features/map/components/MapControls";
export { MapLayersPanel } from "@/features/map/components/MapLayersPanel";
export {
	buildGoogleMapsDirectionsUrl,
	type DirectionsWindow,
	type GoogleMapsDirectionsUrlOptions,
	type LatLngPosition,
	openDirectionsUrl,
	type TravelMode,
} from "@/features/map/directions";
export {
	DirectionsButton,
	type DirectionsButtonProps,
} from "@/features/map/components/DirectionsButton";
export {
	getCurrentUserPosition,
	USER_LOCATION_OPTIONS,
	type UserLocationErrorCode,
	UserLocationError,
	type UserPosition,
} from "@/features/map/user-location";
export {
	MAP_LAYER_VISIBILITY_STORAGE_KEY,
	type MarkerTypeVisibility,
	resolveSentinelVisibility,
	type SelectedSentinelScanIds,
	useMapLayerVisibilityStore,
} from "@/features/map/layer-visibility.store";
export {
	MapView,
	type MapViewProps,
} from "@/features/map/components/MapView";
export {
	createTrackedCustomLayerIds,
	getInteractiveSubLayerMap,
	type MapSyncTarget,
	syncCustomLayersToMap,
	type TrackedCustomLayerIds,
} from "@/features/map/layer-sync";
export type {
	CustomMapLayerDefinition,
	GeoJsonLayerSourceConfig,
	GeoJsonSourceData,
	ImageLayerSourceConfig,
	MapLayerSlot,
	MapLayerSourceConfig,
	PmtilesVectorLayerSourceConfig,
	RasterLayerSourceConfig,
	SelectedMapFeature,
} from "@/features/map/layers.types";
export {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_BOUNDS,
	CLORINDA_MAX_ZOOM,
	CLORINDA_PMTILES_MAX_ZOOM,
	CLORINDA_MIN_ZOOM,
	CLORINDA_PMTILES_EXTRACT_BBOX,
	DEFAULT_GLYPHS_URL,
	DEFAULT_MAP_CONFIG,
	DEFAULT_SPRITE_BASE_URL,
	type MapRuntimeConfig,
	resolveMapConfig,
} from "@/features/map/map.config";
export {
	computeMercatorViewportBounds,
	DEFAULT_VIEWPORT_SIZE,
	isValidViewportBounds,
	MAX_MERCATOR_LAT,
	MERCATOR_TILE_SIZE,
	mercatorX,
	mercatorY,
	projectLngLatToViewport,
	sanitizeCenter,
	sanitizeViewportSize,
	unmercatorLat,
	unmercatorLng,
	type ViewportBounds,
	type ViewportPoint,
	type ViewportSize,
} from "@/features/map/map.projection";
export {
	type MapClickInterceptor,
	type MapViewportState,
	useMapStore,
} from "@/features/map/map.store";
export {
	downloadClorindaTilesOffline,
	ensurePmtilesProtocol,
	resetPmtilesProtocolForTests,
	toPmtilesSourceUrl,
} from "@/features/map/pmtiles-protocol";
export {
	clearPmtilesCache,
	createCachedPmtilesSource,
	downloadPmtilesForOffline,
	getPmtilesCacheName,
	getPmtilesCacheStats,
	listPmtilesTileCoords,
	pruneStalePmtilesCaches,
	type PmtilesCacheStats,
	type PmtilesOfflineProgress,
	type PmtilesOfflineResult,
	type PmtilesTileCoord,
} from "@/features/map/pmtiles-tile-cache";
