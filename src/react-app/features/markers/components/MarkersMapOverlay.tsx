import { Marker } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import { useMapStore } from "@/features/map";
import {
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_ZOOM,
} from "@/features/map/map.config";
import {
	createMarkersLayerDefinition,
	MARKERS_CIRCLE_LAYER_ID,
	MARKERS_LAYER_ID,
	markersToFeatureCollection,
} from "@/features/markers/markers.layers";
import {
	useCreateMarker,
	useDeleteMarker,
	useMarkers,
	useMoveMarker,
} from "@/features/markers/use-markers";
import {
	getCurrentUserMarkerPosition,
	UserLocationError,
} from "@/features/markers/user-location";
import { MarkerDetailDrawer } from "@/features/markers/components/MarkerDetailDrawer";
import { useMarkerPlacementStore } from "@/features/markers/marker-placement.store";
import { useIsCompactViewport } from "@/lib/use-media-query";
import type {
	MarkerPosition,
	MarkerResponse,
} from "../../../../shared/markers";

const MARKER_CREATION_ZOOM = 16;

export function MarkersMapOverlay() {
	const { data: markers } = useMarkers();
	const createMutation = useCreateMarker();
	const createMarkerAt = createMutation.mutate;
	const moveMutation = useMoveMarker();
	const deleteMutation = useDeleteMarker();
	const isCompact = useIsCompactViewport();
	const isPlacing = useMarkerPlacementStore((state) => state.isPlacing);
	const isLocatingUserLocation = useMarkerPlacementStore(
		(state) => state.isLocatingUserLocation,
	);
	const locationError = useMarkerPlacementStore(
		(state) => state.locationError,
	);
	const setPlacing = useMarkerPlacementStore((state) => state.setPlacing);
	const setLocatingUserLocation = useMarkerPlacementStore(
		(state) => state.setLocatingUserLocation,
	);
	const setLocationError = useMarkerPlacementStore(
		(state) => state.setLocationError,
	);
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

	const mapRef = useRef(map);
	const placementAttemptRef = useRef(0);

	useEffect(() => {
		mapRef.current = map;
	}, [map]);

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
		const attempt = ++placementAttemptRef.current;
		let settled = false;

		const handleCreated = (created: MarkerResponse, shouldCenter: boolean) => {
			const mapInstance = mapRef.current;
			if (
				shouldCenter &&
				mapInstance &&
				typeof mapInstance.flyTo === "function"
			) {
				const currentZoom =
					typeof mapInstance.getZoom === "function"
						? mapInstance.getZoom()
						: CLORINDA_DEFAULT_ZOOM;
				mapInstance.flyTo({
					center: [created.lng, created.lat],
					zoom: Math.min(
						CLORINDA_MAX_ZOOM,
						Math.max(currentZoom, MARKER_CREATION_ZOOM),
					),
					duration: 600,
				});
			}
			setSelectedFeature({
				layerId: MARKERS_LAYER_ID,
				mapLayerId: MARKERS_CIRCLE_LAYER_ID,
				lngLat: [created.lng, created.lat],
				properties: { markerId: created.id },
				featureId: created.id,
			});
		};

		const createAtPosition = (
			position: MarkerPosition,
			shouldCenter: boolean,
		) => {
			if (settled) {
				return;
			}
			settled = true;
			setPlacing(false);
			createMarkerAt(position, {
				onSuccess: (created) => handleCreated(created, shouldCenter),
			});
		};

		setMapClickInterceptor(([lng, lat]) => {
			createAtPosition({ lng, lat }, false);
		});

		setLocatingUserLocation(true);
		setLocationError(null);
		getCurrentUserMarkerPosition()
			.then((position) => {
				if (settled || placementAttemptRef.current !== attempt) {
					return;
				}
				setLocatingUserLocation(false);
				createAtPosition(position, true);
			})
			.catch((error: unknown) => {
				if (settled || placementAttemptRef.current !== attempt) {
					return;
				}
				setLocatingUserLocation(false);
				setLocationError(
					error instanceof UserLocationError
						? error.message
						: "No se pudo obtener tu ubicación. Tocá el mapa para ubicar el marcador.",
				);
			});

		return () => {
			placementAttemptRef.current += 1;
			settled = true;
			setMapClickInterceptor(null);
			setLocatingUserLocation(false);
		};
	}, [
		createMarkerAt,
		isPlacing,
		setLocatingUserLocation,
		setLocationError,
		setMapClickInterceptor,
		setPlacing,
		setSelectedFeature,
	]);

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
						{isLocatingUserLocation
							? "Obteniendo tu ubicación…"
							: "Tocá el mapa para ubicar el marcador"}
					</p>
				)}
				{isPlacing && locationError && (
					<p role="alert" className="rounded bg-background/90 px-2 py-1 text-sm text-destructive">
						{locationError}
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
