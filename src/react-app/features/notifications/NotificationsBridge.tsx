import { useEffect, useRef } from "react";
import {
	HYDROMETRY_CIRCLE_LAYER_ID,
	HYDROMETRY_LAYER_ID,
} from "@/features/hydrometry/hydrometry.layers";
import { useHydrometrySnapshot } from "@/features/hydrometry/use-hydrometry-snapshot";
import { useMapStore } from "@/features/map/map.store";
import type { HydrometryStationSnapshot } from "../../../shared/hydrometry";
import {
	formatHydrometryNotification,
	selectNotificationHeroStation,
	shouldDispatchRiverNotification,
} from "../../../shared/notifications";
import { useNotificationsStore } from "./notifications.store";
import { syncNotificationsPushState } from "./use-notifications";

function selectStationOnMap(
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

export function NotificationsBridge(): null {
	const { data: snapshot } = useHydrometrySnapshot();
	const pendingDeepLinkRef = useRef<string | null>(null);
	const stationsRef = useRef<readonly HydrometryStationSnapshot[]>([]);

	useEffect(() => {
		stationsRef.current = snapshot?.stations ?? [];
	}, [snapshot?.stations]);

	useEffect(() => {
		void syncNotificationsPushState();
	}, []);

	useEffect(() => {
		if (typeof window === "undefined") {
			return;
		}
		const url = new URL(window.location.href);
		const stationParam = url.searchParams.get("station");
		if (stationParam) {
			pendingDeepLinkRef.current = stationParam;
		}
	}, []);

	useEffect(() => {
		if (!snapshot || !pendingDeepLinkRef.current) {
			return;
		}
		const stationId = pendingDeepLinkRef.current;
		if (selectStationOnMap(snapshot.stations, stationId)) {
			pendingDeepLinkRef.current = null;
			if (typeof window !== "undefined") {
				const url = new URL(window.location.href);
				url.searchParams.delete("station");
				const next = `${url.pathname}${url.search}${url.hash}`;
				window.history.replaceState(window.history.state, "", next);
			}
		}
	}, [snapshot]);

	useEffect(() => {
		if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
			return;
		}
		const handleMessage = (event: MessageEvent) => {
			const data = event.data as { type?: unknown; stationId?: unknown } | null;
			if (
				data?.type === "OPEN_STATION" &&
				typeof data.stationId === "string" &&
				data.stationId.length > 0
			) {
				if (!selectStationOnMap(stationsRef.current, data.stationId)) {
					pendingDeepLinkRef.current = data.stationId;
				}
			}
		};
		navigator.serviceWorker.addEventListener("message", handleMessage);
		return () => {
			navigator.serviceWorker.removeEventListener("message", handleMessage);
		};
	}, []);

	useEffect(() => {
		if (!snapshot) {
			return;
		}
		const selected = selectNotificationHeroStation(snapshot.stations);
		if (!selected) {
			return;
		}
		if (selected.reading.qualityWarning === "suspicious_jump") {
			return;
		}

		const store = useNotificationsStore.getState();
		const nowIso = new Date().toISOString();
		const nextState = {
			stationId: selected.stationId,
			observedAt: selected.reading.observedAt,
			floodStatus: selected.reading.floodStatus,
			dispatchedAt: nowIso,
		};

		// First visit: seed the last-seen marker silently so we don't repeat data already on screen.
		if (store.lastSeenReading === null) {
			store.setLastSeenReading(nextState);
			return;
		}

		const shouldNotify = shouldDispatchRiverNotification({
			stationId: selected.stationId,
			isFallback: selected.isFallback,
			reading: selected.reading,
			previousState: store.lastSeenReading,
			nowMs: Date.now(),
		});
		if (!shouldNotify) {
			return;
		}

		store.setLastSeenReading(nextState);
		if (store.enabled) {
			store.setInAppNotice(
				formatHydrometryNotification({
					stationId: selected.stationId,
					isFallback: selected.isFallback,
					reading: selected.reading,
				}),
			);
		}
	}, [snapshot]);

	return null;
}
