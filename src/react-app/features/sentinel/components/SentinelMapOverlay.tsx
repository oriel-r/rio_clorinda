import { useEffect, useMemo } from "react";
import {
	resolveSentinelVisibility,
	useMapLayerVisibilityStore,
	useMapStore,
} from "@/features/map";
import {
	type ActiveSentinelLayerInfo,
	SentinelMapBadge,
} from "@/features/sentinel/components/SentinelMapBadge";
import {
	createSentinelLayerDefinition,
	pickSelectedSentinelScan,
	SENTINEL_1_LAYER_ID,
	SENTINEL_2_LAYER_ID,
} from "@/features/sentinel/sentinel.layers";
import { useSentinelSnapshot } from "@/features/sentinel/use-sentinel-snapshot";
import { useConstrainedConnection } from "@/lib/use-constrained-connection";
import { SENTINEL_SENSORS } from "../../../../shared/sentinel";

export function SentinelMapOverlay() {
	const { data: snapshot } = useSentinelSnapshot();
	const { constrained } = useConstrainedConnection();

	const sentinel2Override = useMapLayerVisibilityStore(
		(state) => state.sentinel2Override,
	);
	const sentinel1Override = useMapLayerVisibilityStore(
		(state) => state.sentinel1Override,
	);
	const sentinelOpacity = useMapLayerVisibilityStore(
		(state) => state.sentinelOpacity,
	);
	const selectedSentinelScanIds = useMapLayerVisibilityStore(
		(state) => state.selectedSentinelScanIds,
	);
	const setSentinelOpacity = useMapLayerVisibilityStore(
		(state) => state.setSentinelOpacity,
	);
	const setSelectedSentinelScanId = useMapLayerVisibilityStore(
		(state) => state.setSelectedSentinelScanId,
	);

	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);

	const visibility = useMemo(
		() =>
			resolveSentinelVisibility(
				{ sentinel2Override, sentinel1Override },
				snapshot?.freshestSensor ?? null,
				constrained,
			),
		[
			constrained,
			sentinel1Override,
			sentinel2Override,
			snapshot?.freshestSensor,
		],
	);

	const s2Scans = snapshot?.sensors["sentinel-2"].scans;
	const s1Scans = snapshot?.sensors["sentinel-1"].scans;

	const selectedS2Scan = useMemo(
		() =>
			pickSelectedSentinelScan(
				s2Scans ?? [],
				selectedSentinelScanIds["sentinel-2"],
			),
		[s2Scans, selectedSentinelScanIds],
	);

	const selectedS1Scan = useMemo(
		() =>
			pickSelectedSentinelScan(
				s1Scans ?? [],
				selectedSentinelScanIds["sentinel-1"],
			),
		[s1Scans, selectedSentinelScanIds],
	);

	useEffect(() => {
		if (!visibility["sentinel-2"] || !selectedS2Scan) {
			unregisterLayer(SENTINEL_2_LAYER_ID);
			return;
		}
		registerLayer(
			createSentinelLayerDefinition("sentinel-2", selectedS2Scan, {
				visible: true,
				opacity: sentinelOpacity,
			}),
		);
	}, [
		registerLayer,
		selectedS2Scan,
		sentinelOpacity,
		unregisterLayer,
		visibility,
	]);

	useEffect(() => {
		if (!visibility["sentinel-1"] || !selectedS1Scan) {
			unregisterLayer(SENTINEL_1_LAYER_ID);
			return;
		}
		registerLayer(
			createSentinelLayerDefinition("sentinel-1", selectedS1Scan, {
				visible: true,
				opacity: sentinelOpacity,
			}),
		);
	}, [
		registerLayer,
		selectedS1Scan,
		sentinelOpacity,
		unregisterLayer,
		visibility,
	]);

	useEffect(
		() => () => {
			unregisterLayer(SENTINEL_2_LAYER_ID);
			unregisterLayer(SENTINEL_1_LAYER_ID);
		},
		[unregisterLayer],
	);

	const activeLayers = useMemo<ActiveSentinelLayerInfo[]>(() => {
		if (!snapshot) {
			return [];
		}
		const active: ActiveSentinelLayerInfo[] = [];
		for (const sensor of SENTINEL_SENSORS) {
			if (!visibility[sensor]) {
				continue;
			}
			const scan = sensor === "sentinel-2" ? selectedS2Scan : selectedS1Scan;
			if (!scan) {
				continue;
			}
			active.push({
				sensor,
				scan,
				scans: snapshot.sensors[sensor].scans,
			});
		}
		return active;
	}, [selectedS1Scan, selectedS2Scan, snapshot, visibility]);

	return (
		<SentinelMapBadge
			activeLayers={activeLayers}
			demoMode={snapshot?.demoMode === true}
			opacity={sentinelOpacity}
			onOpacityChange={setSentinelOpacity}
			onSelectScan={setSelectedSentinelScanId}
		/>
	);
}
