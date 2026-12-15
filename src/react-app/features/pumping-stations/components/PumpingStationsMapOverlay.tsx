import { useCallback, useEffect, useMemo } from "react";
import { useMapLayerVisibilityStore, useMapStore } from "@/features/map";
import { registerPumpingStationIconImage } from "@/features/pumping-stations/pumping-station-icon-image";
import {
	createPumpingStationsLayerDefinition,
	PUMPING_STATIONS_LAYER_ID,
	pumpingStationsToFeatureCollection,
} from "@/features/pumping-stations/pumping-stations.layers";
import { PumpingStationDrawer } from "@/features/pumping-stations/components/PumpingStationDrawer";
import {
	usePumpingStationHistory,
	usePumpingStations,
	useUpdatePumpingStationStatus,
} from "@/features/pumping-stations/use-pumping-stations";
import { useIsCompactViewport } from "@/lib/use-media-query";

export function PumpingStationsMapOverlay() {
	const { data: stations } = usePumpingStations();
	const statusMutation = useUpdatePumpingStationStatus();
	const isCompact = useIsCompactViewport();
	const visible = useMapLayerVisibilityStore((state) => state.pumpingStations);

	const map = useMapStore((state) => state.map);
	const selectedFeature = useMapStore((state) => state.selectedFeature);
	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);
	const updateGeoJsonData = useMapStore((state) => state.updateGeoJsonData);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);

	const list = useMemo(() => stations ?? [], [stations]);

	useEffect(() => {
		registerLayer(createPumpingStationsLayerDefinition([]));
		return () => unregisterLayer(PUMPING_STATIONS_LAYER_ID);
	}, [registerLayer, unregisterLayer]);

	useEffect(() => {
		if (!map) {
			return;
		}
		const registerIcon = () => {
			void registerPumpingStationIconImage(map);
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
			PUMPING_STATIONS_LAYER_ID,
			pumpingStationsToFeatureCollection(visible ? list : []),
		);
	}, [list, updateGeoJsonData, visible]);

	useEffect(() => {
		if (!visible && selectedFeature?.layerId === PUMPING_STATIONS_LAYER_ID) {
			setSelectedFeature(null);
		}
	}, [selectedFeature, setSelectedFeature, visible]);

	const selectedStation = useMemo(() => {
		if (selectedFeature?.layerId !== PUMPING_STATIONS_LAYER_ID) {
			return null;
		}
		const id = selectedFeature.properties.pumpingStationId;
		return list.find((station) => station.id === id) ?? null;
	}, [list, selectedFeature]);

	const historyQuery = usePumpingStationHistory(selectedStation?.id ?? null);

	const handleClose = useCallback(
		() => setSelectedFeature(null),
		[setSelectedFeature],
	);

	return (
		<PumpingStationDrawer
			station={selectedStation}
			onClose={handleClose}
			history={historyQuery.data ?? []}
			isHistoryLoading={historyQuery.isPending && selectedStation !== null}
			onSaveStatus={(id, status, onSaved) =>
				statusMutation.mutate({ id, status }, { onSuccess: onSaved })
			}
			isSaving={statusMutation.isPending}
			saveError={
				statusMutation.isError ? statusMutation.error.message : null
			}
			compact={isCompact}
		/>
	);
}
