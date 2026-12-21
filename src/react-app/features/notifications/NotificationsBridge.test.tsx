import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HYDROMETRY_SNAPSHOT_QUERY_KEY } from "@/features/hydrometry/use-hydrometry-snapshot";
import { useMapLayerVisibilityStore } from "@/features/map/layer-visibility.store";
import { useMapStore } from "@/features/map/map.store";
import { MARKERS_QUERY_KEY } from "@/features/markers/use-markers";
import type {
	HydrometryReading,
	HydrometrySnapshotResponse,
} from "../../../shared/hydrometry";
import type { MarkerResponse } from "../../../shared/markers";
import {
	NOTIFICATION_HERO_STATION_ID,
} from "../../../shared/notifications";
import { NotificationsBridge } from "./NotificationsBridge";
import { useNotificationsStore } from "./notifications.store";

const FOLLOW_UP_MARKER_ID = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60";

function buildMarker(overrides: Partial<MarkerResponse> = {}): MarkerResponse {
	return {
		id: FOLLOW_UP_MARKER_ID,
		type: "calle-inundada",
		status: "active",
		moderationStatus: "approved",
		description: "Agua alta en la esquina",
		contactPhone: null,
		donationCategories: [],
		lng: -57.7,
		lat: -25.28,
		createdAt: "2026-12-19T12:00:00.000Z",
		updatedAt: "2026-12-19T12:00:00.000Z",
		images: [],
		isOwner: true,
		followUpPending: false,
		followUpMuted: false,
		lastConfirmedActiveAt: null,
		...overrides,
	};
}

function buildReading(
	overrides: Partial<HydrometryReading> = {},
): HydrometryReading {
	return {
		levelMeters: 4.82,
		rawValue: 482,
		rawUnit: "cm",
		dailyDeltaMeters: 0.12,
		deltaPeriodHours: 24,
		qualityWarning: null,
		floodStatus: "normal",
		alertMarginMeters: 0.53,
		alertLevelMeters: 5.35,
		evacuationLevelMeters: 6.0,
		lowWaterLevelMeters: 1.4,
		observedAt: "2026-12-20T15:00:00.000Z",
		fetchedAt: "2026-12-20T15:05:00.000Z",
		timePrecision: "instant",
		...overrides,
	};
}

function buildSnapshot(reading: HydrometryReading | null): HydrometrySnapshotResponse {
	return {
		generatedAt: "2026-12-20T15:05:00.000Z",
		lastSyncAt: "2026-12-20T15:05:00.000Z",
		lastSuccessfulSyncAt: "2026-12-20T15:05:00.000Z",
		stations: [
			{
				id: NOTIFICATION_HERO_STATION_ID,
				name: "Puerto Pilcomayo (Escala PNA)",
				river: "paraguay",
				country: "AR",
				agency: "ina_alerta5",
				role: "reference",
				coordinates: [-57.65, -25.366667],
				scaleSystem: "PNA_PORT_ZERO",
				isProxied: false,
				proxySourceStationId: null,
				proxyNote: null,
				reading,
				syncStatus: reading ? "ok" : "error",
				lastError: null,
			},
		],
		upstreamTrends: [],
		referenceLevels: [],
	};
}

function createQueryClient(
	initialSnapshot: HydrometrySnapshotResponse,
	initialMarkers: MarkerResponse[] = [],
) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, staleTime: Infinity } },
	});
	client.setQueryData(HYDROMETRY_SNAPSHOT_QUERY_KEY, initialSnapshot);
	client.setQueryData(MARKERS_QUERY_KEY, {
		markers: initialMarkers,
		pendingModerationCount: 0,
	});
	return client;
}

describe("NotificationsBridge", () => {
	beforeEach(() => {
		window.localStorage.clear();
		useNotificationsStore.getState().resetForTests();
		useMapStore.getState().reset();
		window.history.replaceState(null, "", "/");
		vi.stubGlobal(
			"fetch",
			vi.fn(async (input: RequestInfo | URL) => {
				const url = String(input);
				if (url.includes("/api/notifications/config")) {
					return new Response(
						JSON.stringify({ enabled: false, vapidPublicKey: null }),
						{ status: 200, headers: { "Content-Type": "application/json" } },
					);
				}
				if (url.includes("/api/markers")) {
					return new Response(
						JSON.stringify({ markers: [], pendingModerationCount: 0 }),
						{ status: 200, headers: { "Content-Type": "application/json" } },
					);
				}
				return new Response(JSON.stringify(buildSnapshot(buildReading())), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				});
			}),
		);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		window.history.replaceState(null, "", "/");
	});

	it("seeds lastSeenReading silently on first visit and notifies on a newer live reading", async () => {
		const client = createQueryClient(
			buildSnapshot(buildReading({ observedAt: "2026-12-20T15:00:00.000Z" })),
		);
		render(
			<QueryClientProvider client={client}>
				<NotificationsBridge />
			</QueryClientProvider>,
		);

		await waitFor(() => {
			expect(useNotificationsStore.getState().lastSeenReading?.observedAt).toBe(
				"2026-12-20T15:00:00.000Z",
			);
		});
		expect(useNotificationsStore.getState().inAppNotice).toBeNull();

		act(() => {
			client.setQueryData(
				HYDROMETRY_SNAPSHOT_QUERY_KEY,
				buildSnapshot(
					buildReading({
						observedAt: "2026-12-20T16:00:00.000Z",
						levelMeters: 5.05,
						qualityWarning: "suspicious_jump",
					}),
				),
			);
		});
		expect(useNotificationsStore.getState().inAppNotice).toBeNull();

		act(() => {
			client.setQueryData(
				HYDROMETRY_SNAPSHOT_QUERY_KEY,
				buildSnapshot(
					buildReading({
						observedAt: "2026-12-20T17:00:00.000Z",
						levelMeters: 5.1,
					}),
				),
			);
		});

		await waitFor(() => {
			expect(useNotificationsStore.getState().inAppNotice?.title).toBe(
				"Puerto Pilcomayo: 5.10 m",
			);
		});
	});

	it("shows a toast on return visit when a newer measurement arrived while closed", async () => {
		useNotificationsStore.getState().setLastSeenReading({
			stationId: NOTIFICATION_HERO_STATION_ID,
			observedAt: "2026-12-20T12:00:00.000Z",
			floodStatus: "normal",
			dispatchedAt: "2026-12-20T12:05:00.000Z",
		});
		const client = createQueryClient(
			buildSnapshot(
				buildReading({
					observedAt: "2026-12-20T15:00:00.000Z",
					levelMeters: 4.95,
				}),
			),
		);
		render(
			<QueryClientProvider client={client}>
				<NotificationsBridge />
			</QueryClientProvider>,
		);

		await waitFor(() => {
			expect(useNotificationsStore.getState().inAppNotice?.title).toBe(
				"Puerto Pilcomayo: 4.95 m",
			);
		});
	});

	it("opens the station from ?station= deep-link and cleans the query string", async () => {
		window.history.replaceState(
			null,
			"",
			`/?station=${encodeURIComponent(NOTIFICATION_HERO_STATION_ID)}`,
		);
		const client = createQueryClient(buildSnapshot(buildReading()));
		render(
			<QueryClientProvider client={client}>
				<NotificationsBridge />
			</QueryClientProvider>,
		);

		await waitFor(() => {
			expect(
				useMapStore.getState().selectedFeature?.properties.stationId,
			).toBe(NOTIFICATION_HERO_STATION_ID);
		});
		expect(window.location.search).toBe("");
	});

	it("opens a marker from ?marker=&followup=1 deep-link, reveals hidden type, and cleans query params", async () => {
		useMapLayerVisibilityStore
			.getState()
			.setMarkerTypeVisible("calle-inundada", false);
		window.history.replaceState(
			null,
			"",
			`/?marker=${encodeURIComponent(FOLLOW_UP_MARKER_ID)}&followup=1`,
		);
		const client = createQueryClient(buildSnapshot(buildReading()), [
			buildMarker(),
		]);
		render(
			<QueryClientProvider client={client}>
				<NotificationsBridge />
			</QueryClientProvider>,
		);

		await waitFor(() => {
			expect(
				useMapStore.getState().selectedFeature?.properties.markerId,
			).toBe(FOLLOW_UP_MARKER_ID);
		});
		expect(
			useMapLayerVisibilityStore.getState().markerTypes["calle-inundada"],
		).toBe(true);
		expect(window.location.search).toBe("");
	});

	it("shows a follow-up in-app toast unless dismissed recently or disabled", async () => {
		const client = createQueryClient(buildSnapshot(buildReading()), [
			buildMarker({ followUpPending: true }),
		]);
		render(
			<QueryClientProvider client={client}>
				<NotificationsBridge />
			</QueryClientProvider>,
		);

		await waitFor(() => {
			expect(useNotificationsStore.getState().inAppNotice).toMatchObject({
				type: "marker-follow-up",
				markerId: FOLLOW_UP_MARKER_ID,
			});
		});

		act(() => {
			useNotificationsStore
				.getState()
				.dismissMarkerFollowUpNotice(FOLLOW_UP_MARKER_ID);
			useNotificationsStore.getState().setInAppNotice(null);
		});
		expect(useNotificationsStore.getState().inAppNotice).toBeNull();
	});

	it("does not overwrite an active river alert with a marker follow-up toast", async () => {
		useNotificationsStore.getState().setLastSeenReading({
			stationId: NOTIFICATION_HERO_STATION_ID,
			observedAt: "2026-12-20T12:00:00.000Z",
			floodStatus: "normal",
			dispatchedAt: "2026-12-20T12:05:00.000Z",
		});
		const client = createQueryClient(
			buildSnapshot(
				buildReading({
					observedAt: "2026-12-20T15:00:00.000Z",
					levelMeters: 5.5,
					floodStatus: "alert",
				}),
			),
			[buildMarker({ followUpPending: true })],
		);
		render(
			<QueryClientProvider client={client}>
				<NotificationsBridge />
			</QueryClientProvider>,
		);

		await waitFor(() => {
			expect(useNotificationsStore.getState().inAppNotice?.type).toBe(
				"hydrometry-reading",
			);
		});
	});
});
