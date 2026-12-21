import {
	HYDROMETRY_CIRCLE_LAYER_ID,
	HYDROMETRY_LAYER_ID,
} from "@/features/hydrometry/hydrometry.layers";
import {
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_ZOOM,
} from "@/features/map/map.config";
import { useMapLayerVisibilityStore } from "@/features/map/layer-visibility.store";
import { useMapStore } from "@/features/map/map.store";
import {
	MARKERS_CIRCLE_LAYER_ID,
	MARKERS_LAYER_ID,
} from "@/features/markers/markers.layers";
import type { HydrometryStationSnapshot } from "../../../shared/hydrometry";
import type { MarkerResponse } from "../../../shared/markers";

const MARKER_DEEP_LINK_ZOOM = 16;

export function selectStationOnMap(
	stations: readonly HydrometryStationSnapshot[],
	stationId: string,
): boolean {
	const station = stations.find((entry) => entry.id === stationId);
	if (!station) {
		return false;
	}
	useMapStore.getState().setSelectedFeature({
		layerId: HYDROMETRY_LAYER_ID,
		mapLayerId: HYDROMETRY_CIRCLE_LAYER_ID,
		lngLat: [station.coordinates[0], station.coordinates[1]],
		properties: {
			stationId: station.id,
		},
		featureId: station.id,
	});
	return true;
}

export function selectMarkerOnMap(
	markers: readonly MarkerResponse[],
	markerId: string,
): boolean {
	const marker = markers.find(
		(entry) => entry.id === markerId && entry.status !== "resolved",
	);
	if (!marker) {
		return false;
	}
	useMapLayerVisibilityStore.getState().setMarkerTypeVisible(marker.type, true);
	const mapState = useMapStore.getState();
	mapState.setSelectedFeature({
		layerId: MARKERS_LAYER_ID,
		mapLayerId: MARKERS_CIRCLE_LAYER_ID,
		lngLat: [marker.lng, marker.lat],
		properties: {
			markerId: marker.id,
		},
		featureId: marker.id,
	});
	const map = mapState.map;
	if (map && typeof map.flyTo === "function") {
		const currentZoom =
			typeof map.getZoom === "function" ? map.getZoom() : CLORINDA_DEFAULT_ZOOM;
		map.flyTo({
			center: [marker.lng, marker.lat],
			zoom: Math.min(
				CLORINDA_MAX_ZOOM,
				Math.max(currentZoom, MARKER_DEEP_LINK_ZOOM),
			),
			duration: 600,
		});
	}
	return true;
}
