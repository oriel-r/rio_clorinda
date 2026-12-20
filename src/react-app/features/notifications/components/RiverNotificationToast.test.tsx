import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HYDROMETRY_SNAPSHOT_QUERY_KEY } from "@/features/hydrometry/use-hydrometry-snapshot";
import { useMapStore } from "@/features/map/map.store";
import {
	formatHydrometryNotification,
	NOTIFICATION_HERO_STATION_ID,
} from "../../../../shared/notifications";
import { useNotificationsStore } from "../notifications.store";
import { RiverNotificationToast } from "./RiverNotificationToast";

function createClient() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false, staleTime: Infinity } },
	});
	client.setQueryData(HYDROMETRY_SNAPSHOT_QUERY_KEY, {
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
				reading: null,
				syncStatus: "ok",
				lastError: null,
			},
		],
		upstreamTrends: [],
		referenceLevels: [],
	});
	return client;
}

describe("RiverNotificationToast", () => {
	beforeEach(() => {
		window.localStorage.clear();
		useNotificationsStore.getState().resetForTests();
		useMapStore.getState().reset();
	});

	afterEach(() => {
		vi.useRealTimers();
		useNotificationsStore.getState().resetForTests();
	});

	it("opens the station drawer when clicked and dismisses the toast", async () => {
		const user = userEvent.setup();
		useNotificationsStore.getState().setInAppNotice(
			formatHydrometryNotification({
				stationId: NOTIFICATION_HERO_STATION_ID,
				isFallback: false,
				reading: {
					levelMeters: 4.82,
					dailyDeltaMeters: 0.12,
					deltaPeriodHours: 24,
					floodStatus: "normal",
					observedAt: "2026-12-20T15:00:00.000Z",
					timePrecision: "instant",
				},
			}),
		);

		render(
			<QueryClientProvider client={createClient()}>
				<RiverNotificationToast />
			</QueryClientProvider>,
		);

		await user.click(
			screen.getByRole("button", { name: /Puerto Pilcomayo: 4.82 m/i }),
		);
		expect(useMapStore.getState().selectedFeature?.properties.stationId).toBe(
			NOTIFICATION_HERO_STATION_ID,
		);
		expect(useNotificationsStore.getState().inAppNotice).toBeNull();
	});

	it("auto-dismisses normal readings after 12s unless hovered, and keeps alert readings persistent", () => {
		vi.useFakeTimers();
		useNotificationsStore.getState().setInAppNotice(
			formatHydrometryNotification({
				stationId: NOTIFICATION_HERO_STATION_ID,
				isFallback: false,
				reading: {
					levelMeters: 4.82,
					dailyDeltaMeters: 0.12,
					deltaPeriodHours: 24,
					floodStatus: "normal",
					observedAt: "2026-12-20T15:00:00.000Z",
					timePrecision: "instant",
				},
			}),
		);

		render(
			<QueryClientProvider client={createClient()}>
				<RiverNotificationToast />
			</QueryClientProvider>,
		);

		const toast = screen.getByTestId("river-notification-toast");
		fireEvent.mouseEnter(toast);
		act(() => {
			vi.advanceTimersByTime(15_000);
		});
		expect(useNotificationsStore.getState().inAppNotice).not.toBeNull();

		fireEvent.mouseLeave(toast);
		act(() => {
			vi.advanceTimersByTime(12_000);
		});
		expect(useNotificationsStore.getState().inAppNotice).toBeNull();

		act(() => {
			useNotificationsStore.getState().setInAppNotice(
				formatHydrometryNotification({
					stationId: NOTIFICATION_HERO_STATION_ID,
					isFallback: false,
					reading: {
						levelMeters: 5.5,
						dailyDeltaMeters: 0.4,
						deltaPeriodHours: 24,
						floodStatus: "alert",
						observedAt: "2026-12-20T16:00:00.000Z",
						timePrecision: "instant",
					},
				}),
			);
		});
		act(() => {
			vi.advanceTimersByTime(60_000);
		});
		expect(useNotificationsStore.getState().inAppNotice).not.toBeNull();
	});
});
