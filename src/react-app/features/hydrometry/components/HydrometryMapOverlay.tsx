import { useCallback, useEffect, useMemo, useState } from "react";
import { EdgeIndicatorsOverlay } from "@/features/hydrometry/components/EdgeIndicatorsOverlay";
import { StationDetailDrawer } from "@/features/hydrometry/components/StationDetailDrawer";
import { StationMarkersOverlay } from "@/features/hydrometry/components/StationMarkersOverlay";
import { UpstreamTrendPanel } from "@/features/hydrometry/components/UpstreamTrendPanel";
import {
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
import { useHydrometrySnapshot } from "@/features/hydrometry/use-hydrometry-snapshot";
import { useMapStore } from "@/features/map";
import type { HydrometryStationSnapshot } from "../../../../shared/api";

export function HydrometryMapOverlay() {
	const { data: snapshot, isLoading, isError, error } = useHydrometrySnapshot();
	const [measuredHudRect, setMeasuredHudRect] =
		useState<HudExclusionRect | null>(null);
	const [isPanelExpanded, setIsPanelExpanded] = useState(true);

	const center = useMapStore((state) => state.center);
	const zoom = useMapStore((state) => state.zoom);
	const bearing = useMapStore((state) => state.bearing);
	const bounds = useMapStore((state) => state.bounds);
	const containerSize = useMapStore((state) => state.containerSize);
	const selectedFeature = useMapStore((state) => state.selectedFeature);
	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);
	const updateGeoJsonData = useMapStore((state) => state.updateGeoJsonData);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);

	useEffect(() => {
		registerLayer(createHydrometryLayerDefinition([]));
		return () => {
			unregisterLayer(HYDROMETRY_LAYER_ID);
		};
	}, [registerLayer, unregisterLayer]);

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

	const effectiveHudExclusion = useMemo(
		() =>
			measuredHudRect ??
			resolveDefaultTopLeftHudExclusion(containerSize, isPanelExpanded),
		[containerSize, isPanelExpanded, measuredHudRect],
	);

	const partitioned = useMemo(
		() =>
			partitionStationsByViewport(
				stations,
				{ center, zoom, bearing, bounds, containerSize },
				{
					exclusionRects: [effectiveHudExclusion],
				},
			),
		[bearing, bounds, center, containerSize, effectiveHudExclusion, stations, zoom],
	);

	return (
		<>
			<StationMarkersOverlay
				stations={partitioned.inBounds}
				selectedStationId={selectedStationId}
				onSelectStation={handleSelectStation}
			/>

			<EdgeIndicatorsOverlay
				indicators={partitioned.outOfBounds}
				selectedStationId={selectedStationId}
				onSelectStation={handleSelectStation}
			/>

			<UpstreamTrendPanel
				upstreamTrends={snapshot?.upstreamTrends ?? []}
				isLoading={isLoading}
				isError={isError}
				errorMessage={error instanceof Error ? error.message : null}
				lastSuccessfulSyncAt={snapshot?.lastSuccessfulSyncAt ?? null}
				onSelectStation={handleSelectStation}
				onBoundsChange={handleHudBoundsChange}
				onExpandedChange={setIsPanelExpanded}
			/>

			<StationDetailDrawer
				station={selectedStation}
				proxySourceStationName={proxySourceStationName}
				onClose={handleCloseDrawer}
			/>
		</>
	);
}
