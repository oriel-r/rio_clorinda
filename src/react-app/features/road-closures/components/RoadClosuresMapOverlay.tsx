import { useCallback, useEffect, useMemo, useState } from "react";
import { useMapLayerVisibilityStore, useMapStore } from "@/features/map";
import { RoadClosureDrawer } from "@/features/road-closures/components/RoadClosureDrawer";
import { registerRoadClosureIconImages } from "@/features/road-closures/road-closure-icon-image";
import {
	createRoadClosuresLayerDefinition,
	ROAD_CLOSURES_LAYER_ID,
	roadClosuresToFeatureCollection,
} from "@/features/road-closures/road-closures.layers";
import { useRoadClosures } from "@/features/road-closures/use-road-closures";
import { useIsCompactViewport } from "@/lib/use-media-query";
import {
	resolveRoadClosureState,
	type RoadClosureResponse,
} from "../../../../shared/road-closures";

const MAX_TRANSITION_TIMER_MS = 3_600_000;

function findNextTransitionMs(
	closures: readonly RoadClosureResponse[],
	nowMs: number,
): number | null {
	let nextMs: number | null = null;
	for (const closure of closures) {
		for (const iso of [closure.startsAt, closure.endsAt]) {
			if (!iso) {
				continue;
			}
			const timestamp = Date.parse(iso);
			if (!Number.isFinite(timestamp) || timestamp <= nowMs) {
				continue;
			}
			if (nextMs === null || timestamp < nextMs) {
				nextMs = timestamp;
			}
		}
	}
	return nextMs;
}

export function RoadClosuresMapOverlay() {
	const { data: closures } = useRoadClosures();
	const isCompact = useIsCompactViewport();
	const visible = useMapLayerVisibilityStore((state) => state.roadClosures);
	const [nowMs, setNowMs] = useState(() => Date.now());

	const map = useMapStore((state) => state.map);
	const selectedFeature = useMapStore((state) => state.selectedFeature);
	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);
	const updateGeoJsonData = useMapStore((state) => state.updateGeoJsonData);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);

	const list = useMemo(() => closures ?? [], [closures]);

	useEffect(() => {
		const nextTransitionMs = findNextTransitionMs(list, nowMs);
		if (nextTransitionMs === null) {
			return;
		}
		const delayMs = Math.min(
			Math.max(nextTransitionMs - nowMs, 0),
			MAX_TRANSITION_TIMER_MS,
		);
		const timer = setTimeout(() => {
			setNowMs(Date.now());
		}, delayMs);
		return () => clearTimeout(timer);
	}, [list, nowMs]);

	useEffect(() => {
		const handleVisibilityChange = () => {
			if (document.visibilityState === "visible") {
				setNowMs(Date.now());
			}
		};
		document.addEventListener("visibilitychange", handleVisibilityChange);
		return () => {
			document.removeEventListener("visibilitychange", handleVisibilityChange);
		};
	}, []);

	useEffect(() => {
		registerLayer(createRoadClosuresLayerDefinition([], nowMs));
		return () => unregisterLayer(ROAD_CLOSURES_LAYER_ID);
		// Register layer definition once on mount; data updates flow via updateGeoJsonData.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [registerLayer, unregisterLayer]);

	useEffect(() => {
		if (!map) {
			return;
		}
		const registerIcons = () => {
			void registerRoadClosureIconImages(map);
		};
		registerIcons();
		if (typeof map.on === "function" && typeof map.off === "function") {
			map.on("style.load", registerIcons);
			return () => {
				map.off("style.load", registerIcons);
			};
		}
	}, [map]);

	useEffect(() => {
		updateGeoJsonData(
			ROAD_CLOSURES_LAYER_ID,
			roadClosuresToFeatureCollection(visible ? list : [], nowMs),
		);
	}, [list, nowMs, updateGeoJsonData, visible]);

	const selectedSelection = useMemo(() => {
		if (!visible || selectedFeature?.layerId !== ROAD_CLOSURES_LAYER_ID) {
			return null;
		}
		const id = selectedFeature.properties.roadClosureId;
		const closure = list.find((item) => item.id === id) ?? null;
		if (!closure) {
			return null;
		}
		const state = resolveRoadClosureState(closure, nowMs);
		if (state === "expired") {
			return null;
		}
		return { closure, state };
	}, [list, nowMs, selectedFeature, visible]);

	useEffect(() => {
		if (selectedFeature?.layerId !== ROAD_CLOSURES_LAYER_ID) {
			return;
		}
		if (!visible || selectedSelection === null) {
			setSelectedFeature(null);
		}
	}, [selectedFeature, selectedSelection, setSelectedFeature, visible]);

	const handleClose = useCallback(
		() => setSelectedFeature(null),
		[setSelectedFeature],
	);

	return (
		<RoadClosureDrawer
			closure={selectedSelection?.closure ?? null}
			state={selectedSelection?.state ?? null}
			onClose={handleClose}
			compact={isCompact}
		/>
	);
}
