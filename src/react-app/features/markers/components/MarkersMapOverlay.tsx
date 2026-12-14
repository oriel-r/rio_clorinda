import { Marker } from "maplibre-gl";
import { useCallback, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { useMapStore } from "@/features/map";
import {
	createMarkersLayerDefinition,
	MARKERS_LAYER_ID,
	markersToFeatureCollection,
} from "@/features/markers/markers.layers";
import {
	useCreateMarker,
	useDeleteMarker,
	useMarkers,
	useMoveMarker,
} from "@/features/markers/use-markers";
import { MarkerDetailDrawer } from "@/features/markers/components/MarkerDetailDrawer";
import { useMarkerPlacementStore } from "@/features/markers/marker-placement.store";
import { useIsCompactViewport } from "@/lib/use-media-query";
import type { MarkerResponse } from "../../../../shared/markers";

export function MarkersMapOverlay() {
	const { data: markers } = useMarkers();
	const createMutation = useCreateMarker();
	const moveMutation = useMoveMarker();
	const deleteMutation = useDeleteMarker();
	const isCompact = useIsCompactViewport();
	const isPlacing = useMarkerPlacementStore((state) => state.isPlacing);
	const setPlacing = useMarkerPlacementStore((state) => state.setPlacing);
	const togglePlacing = useMarkerPlacementStore((state) => state.togglePlacing);

	const map = useMapStore((state) => state.map);
	const selectedFeature = useMapStore((state) => state.selectedFeature);
	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);
	const updateGeoJsonData = useMapStore((state) => state.updateGeoJsonData);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);
	const setMapClickInterceptor = useMapStore(
		(state) => state.setMapClickInterceptor,
	);

	const list = useMemo(() => markers ?? [], [markers]);

	useEffect(() => {
		registerLayer(createMarkersLayerDefinition([]));
		return () => unregisterLayer(MARKERS_LAYER_ID);
	}, [registerLayer, unregisterLayer]);

	useEffect(() => {
		updateGeoJsonData(MARKERS_LAYER_ID, markersToFeatureCollection(list));
	}, [list, updateGeoJsonData]);

	useEffect(() => {
		if (!isPlacing) {
			return;
		}
		setMapClickInterceptor(([lng, lat]) => {
			setPlacing(false);
			createMutation.mutate({ lng, lat });
		});
		return () => setMapClickInterceptor(null);
	}, [isPlacing, setPlacing, setMapClickInterceptor, createMutation]);

	const selectedMarker: MarkerResponse | null = useMemo(() => {
		if (selectedFeature?.layerId !== MARKERS_LAYER_ID) {
			return null;
		}
		const id = selectedFeature.properties.markerId;
		return list.find((marker) => marker.id === id) ?? null;
	}, [list, selectedFeature]);

	const selectedId = selectedMarker?.id ?? null;
	const selectedLng = selectedMarker?.lng;
	const selectedLat = selectedMarker?.lat;

	useEffect(() => {
		if (!map || !selectedId || selectedLng === undefined || selectedLat === undefined) {
			return;
		}
		const handle = new Marker({ draggable: true, color: "#e11d48" })
			.setLngLat([selectedLng, selectedLat])
			.addTo(map);
		handle.on("dragend", () => {
			const { lng, lat } = handle.getLngLat();
			moveMutation.mutate({ id: selectedId, position: { lng, lat } });
		});
		return () => {
			handle.remove();
		};
	}, [map, selectedId, selectedLng, selectedLat, moveMutation]);

	const handleClose = useCallback(
		() => setSelectedFeature(null),
		[setSelectedFeature],
	);

	return (
		<>
			<div
				className={
					isCompact
						? "absolute inset-x-4 bottom-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px)+1.5rem)] z-20 flex flex-col items-center gap-2"
						: "absolute bottom-4 left-4 z-20 flex flex-col gap-2"
				}
			>
				{!isCompact && (
					<Button type="button" aria-pressed={isPlacing} onClick={togglePlacing}>
						{isPlacing ? "Cancelar" : "Agregar marcador"}
					</Button>
				)}
				{isPlacing && (
					<p role="status" className="rounded bg-background/90 px-2 py-1 text-sm">
						Tocá el mapa para ubicar el marcador
					</p>
				)}
				{createMutation.isError && (
					<p role="alert" className="rounded bg-background/90 px-2 py-1 text-sm text-destructive">
						{createMutation.error.message}
					</p>
				)}
			</div>
			<MarkerDetailDrawer
				marker={selectedMarker}
				onClose={handleClose}
				onDelete={(id) => deleteMutation.mutate(id)}
				isDeleting={deleteMutation.isPending}
				compact={isCompact}
			/>
		</>
	);
}

