import { useCallback, useEffect, useMemo } from "react";
import { useMapLayerVisibilityStore, useMapStore } from "@/features/map";
import { registerEvacuationCenterIconImage } from "@/features/evacuation-centers/evacuation-center-icon-image";
import {
	createEvacuationCentersLayerDefinition,
	EVACUATION_CENTERS_LAYER_ID,
	evacuationCentersToFeatureCollection,
} from "@/features/evacuation-centers/evacuation-centers.layers";
import { EvacuationCenterDrawer } from "@/features/evacuation-centers/components/EvacuationCenterDrawer";
import { useEvacuationCenters } from "@/features/evacuation-centers/use-evacuation-centers";
import { useIsCompactViewport } from "@/lib/use-media-query";

export function EvacuationCentersMapOverlay() {
	const { data: centers } = useEvacuationCenters();
	const isCompact = useIsCompactViewport();
	const visible = useMapLayerVisibilityStore((state) => state.evacuationCenters);

	const map = useMapStore((state) => state.map);
	const selectedFeature = useMapStore((state) => state.selectedFeature);
	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);
	const updateGeoJsonData = useMapStore((state) => state.updateGeoJsonData);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);

	const list = useMemo(() => centers ?? [], [centers]);

	useEffect(() => {
		registerLayer(createEvacuationCentersLayerDefinition([]));
		return () => unregisterLayer(EVACUATION_CENTERS_LAYER_ID);
	}, [registerLayer, unregisterLayer]);

	useEffect(() => {
		if (!map) {
			return;
		}
		const registerIcon = () => {
			void registerEvacuationCenterIconImage(map);
		};
		registerIcon();
		if (typeof map.on === "function" && typeof map.off === "function") {
			map.on("style.load", registerIcon);
			return () => {
				map.off("style.load", registerIcon);
			};
		}
	}, [map]);

	useEffect(() => {
		updateGeoJsonData(
			EVACUATION_CENTERS_LAYER_ID,
			evacuationCentersToFeatureCollection(visible ? list : []),
		);
	}, [list, updateGeoJsonData, visible]);

	useEffect(() => {
		if (!visible && selectedFeature?.layerId === EVACUATION_CENTERS_LAYER_ID) {
			setSelectedFeature(null);
		}
	}, [selectedFeature, setSelectedFeature, visible]);

	const selectedCenter = useMemo(() => {
		if (selectedFeature?.layerId !== EVACUATION_CENTERS_LAYER_ID) {
			return null;
		}
		const id = selectedFeature.properties.evacuationCenterId;
		return list.find((center) => center.id === id) ?? null;
	}, [list, selectedFeature]);

	const handleClose = useCallback(
		() => setSelectedFeature(null),
		[setSelectedFeature],
	);

	return (
		<EvacuationCenterDrawer
			center={selectedCenter}
			onClose={handleClose}
			compact={isCompact}
		/>
	);
}
