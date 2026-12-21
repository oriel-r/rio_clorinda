import { useEffect, useRef } from "react";
import { useHydrometrySnapshot } from "@/features/hydrometry/use-hydrometry-snapshot";
import { useMarkers } from "@/features/markers/use-markers";
import type { HydrometryStationSnapshot } from "../../../shared/hydrometry";
import {
	LEGACY_MARKER_TYPE,
	type MarkerResponse,
} from "../../../shared/markers";
import {
	formatHydrometryNotification,
	formatMarkerFollowUpNotification,
	MARKER_FOLLOW_UP_IN_APP_DISMISS_MS,
	selectNotificationHeroStation,
	shouldDispatchRiverNotification,
} from "../../../shared/notifications";
import {
	selectMarkerOnMap,
	selectStationOnMap,
} from "./notification-navigation";
import { useNotificationsStore } from "./notifications.store";
import { syncNotificationsPushState } from "./use-notifications";

export function NotificationsBridge(): null {
	const { data: snapshot } = useHydrometrySnapshot();
	const { data: markers } = useMarkers();
	const pendingDeepLinkRef = useRef<string | null>(null);
	const pendingMarkerDeepLinkRef = useRef<string | null>(null);
	const stationsRef = useRef<readonly HydrometryStationSnapshot[]>([]);
	const markersRef = useRef<readonly MarkerResponse[]>([]);

	useEffect(() => {
		stationsRef.current = snapshot?.stations ?? [];
	}, [snapshot?.stations]);

	useEffect(() => {
		markersRef.current = markers ?? [];
	}, [markers]);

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
		const markerParam = url.searchParams.get("marker");
		if (markerParam) {
			pendingMarkerDeepLinkRef.current = markerParam;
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
		if (!markers || !pendingMarkerDeepLinkRef.current) {
			return;
		}
		const markerId = pendingMarkerDeepLinkRef.current;
		if (selectMarkerOnMap(markers, markerId)) {
			pendingMarkerDeepLinkRef.current = null;
			if (typeof window !== "undefined") {
				const url = new URL(window.location.href);
				url.searchParams.delete("marker");
				url.searchParams.delete("followup");
				const next = `${url.pathname}${url.search}${url.hash}`;
				window.history.replaceState(window.history.state, "", next);
			}
		}
	}, [markers]);

	useEffect(() => {
		if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
			return;
		}
		const handleMessage = (event: MessageEvent) => {
			const data = event.data as {
				type?: unknown;
				stationId?: unknown;
				markerId?: unknown;
			} | null;
			if (
				data?.type === "OPEN_STATION" &&
				typeof data.stationId === "string" &&
				data.stationId.length > 0
			) {
				if (!selectStationOnMap(stationsRef.current, data.stationId)) {
					pendingDeepLinkRef.current = data.stationId;
				}
				return;
			}
			if (
				data?.type === "OPEN_MARKER_FOLLOW_UP" &&
				typeof data.markerId === "string" &&
				data.markerId.length > 0
			) {
				if (!selectMarkerOnMap(markersRef.current, data.markerId)) {
					pendingMarkerDeepLinkRef.current = data.markerId;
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

	const enabled = useNotificationsStore((state) => state.enabled);
	const markerFollowUpsEnabled = useNotificationsStore(
		(state) => state.markerFollowUpsEnabled,
	);
	const inAppNotice = useNotificationsStore((state) => state.inAppNotice);
	const dismissedFollowUps = useNotificationsStore(
		(state) => state.dismissedFollowUps,
	);

	useEffect(() => {
		if (!markers) {
			return;
		}
		const store = useNotificationsStore.getState();
		const currentNotice = store.inAppNotice;
		if (currentNotice?.type === "marker-follow-up") {
			const matching = markers.find(
				(entry) => entry.id === currentNotice.markerId,
			);
			if (!matching || !matching.followUpPending || matching.status !== "active") {
				store.setInAppNotice(null);
			}
			return;
		}
		if (!enabled || !markerFollowUpsEnabled || currentNotice !== null) {
			return;
		}
		const nowMs = Date.now();
		const candidate = markers.find((marker) => {
			if (
				!marker.followUpPending ||
				marker.status !== "active" ||
				marker.type === LEGACY_MARKER_TYPE
			) {
				return false;
			}
			const dismissedAt = dismissedFollowUps[marker.id];
			if (!dismissedAt) {
				return true;
			}
			const dismissedMs = Date.parse(dismissedAt);
			return (
				!Number.isFinite(dismissedMs) ||
				nowMs - dismissedMs >= MARKER_FOLLOW_UP_IN_APP_DISMISS_MS
			);
		});
		if (!candidate || candidate.type === LEGACY_MARKER_TYPE) {
			return;
		}
		store.setInAppNotice(
			formatMarkerFollowUpNotification({
				markerId: candidate.id,
				markerType: candidate.type,
				description: candidate.description,
				followUpNumber: 1,
			}),
		);
	}, [dismissedFollowUps, enabled, inAppNotice, markerFollowUpsEnabled, markers]);

	return null;
}
