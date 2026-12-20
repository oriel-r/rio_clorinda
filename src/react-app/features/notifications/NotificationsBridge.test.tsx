import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HYDROMETRY_SNAPSHOT_QUERY_KEY } from "@/features/hydrometry/use-hydrometry-snapshot";
import { useMapStore } from "@/features/map/map.store";
import type {
	HydrometryReading,
	HydrometrySnapshotResponse,
} from "../../../shared/hydrometry";
import {
	NOTIFICATION_HERO_STATION_ID,
} from "../../../shared/notifications";
import { NotificationsBridge } from "./NotificationsBridge";
import { useNotificationsStore } from "./notifications.store";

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

function createQueryClient(initialSnapshot: HydrometrySnapshotResponse) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, staleTime: Infinity } },
	});
	client.setQueryData(HYDROMETRY_SNAPSHOT_QUERY_KEY, initialSnapshot);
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
});
