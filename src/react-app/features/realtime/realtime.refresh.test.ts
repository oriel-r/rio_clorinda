import {
	QueryClient,
	QueryObserver,
	type QueryKey,
} from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HYDROMETRY_SNAPSHOT_QUERY_KEY } from "@/features/hydrometry/use-hydrometry-snapshot";
import { MARKERS_QUERY_KEY } from "@/features/markers/use-markers";
import { PUMPING_STATIONS_QUERY_KEY } from "@/features/pumping-stations/use-pumping-stations";
import { ROAD_CLOSURES_QUERY_KEY } from "@/features/road-closures/use-road-closures";
import { SENTINEL_SNAPSHOT_QUERY_KEY } from "@/features/sentinel/use-sentinel-snapshot";
import { WEATHER_SNAPSHOT_QUERY_KEY } from "@/features/weather/use-weather-snapshot";
import {
	getHydrometrySnapshot,
	getSentinelSnapshot,
	getWeatherSnapshot,
	listMarkers,
	listPumpingStationHistory,
	listPumpingStations,
	listRoadClosures,
} from "@/lib/api";
import {
	createRealtimeRefreshScheduler,
	refreshRealtimeResource,
} from "./realtime.refresh";

vi.mock("@/lib/api", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/api")>();
	return {
		...actual,
		listMarkers: vi.fn(),
		listPumpingStations: vi.fn(),
		listPumpingStationHistory: vi.fn(),
		getHydrometrySnapshot: vi.fn(),
		getWeatherSnapshot: vi.fn(),
		getSentinelSnapshot: vi.fn(),
		listRoadClosures: vi.fn(),
	};
});

const READ_OPTIONS = { bypassServiceWorkerCache: true };
const MARKER = {
	id: "marker-1",
	type: "calle-inundada" as const,
	status: "active" as const,
	moderationStatus: "approved" as const,
	description: null,
	contactPhone: null,
	donationCategories: [],
	lng: -57.7,
	lat: -25.28,
	createdAt: "2026-12-16T12:00:00.000Z",
	updatedAt: "2026-12-16T12:00:00.000Z",
	images: [],
	isOwner: false,
	followUpPending: false,
	followUpMuted: false,
	lastConfirmedActiveAt: null,
};

function activate(
	queryClient: QueryClient,
	queryKey: QueryKey,
	initialData: unknown,
): () => void {
	const observer = new QueryObserver(queryClient, {
		queryKey,
		queryFn: async () => initialData,
		initialData: initialData as never,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const unsubscribe = observer.subscribe(() => undefined);
	return unsubscribe;
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe("realtime active query refresh", () => {
	it("force-refreshes an active markers query through the network-only path", async () => {
		const queryClient = new QueryClient();
		const unsubscribe = activate(queryClient, MARKERS_QUERY_KEY, {
			markers: [],
			pendingModerationCount: 0,
		});
		const fresh = { markers: [MARKER], pendingModerationCount: 1 };
		vi.mocked(listMarkers).mockResolvedValue(fresh);

		await refreshRealtimeResource(queryClient, "markers");

		expect(listMarkers).toHaveBeenCalledWith(
			expect.any(AbortSignal),
			READ_OPTIONS,
		);
		expect(queryClient.getQueryData(MARKERS_QUERY_KEY)).toEqual(fresh);
		unsubscribe();
	});

	it("skips resources with no active query to avoid downloading unused layers", async () => {
		const queryClient = new QueryClient();
		queryClient.setQueryData(MARKERS_QUERY_KEY, {
			markers: [],
			pendingModerationCount: 0,
		});

		await refreshRealtimeResource(queryClient, "markers");
		expect(listMarkers).not.toHaveBeenCalled();
	});

	it("refreshes active pumping stations and their active history", async () => {
		const queryClient = new QueryClient();
		const listUnsubscribe = activate(
			queryClient,
			PUMPING_STATIONS_QUERY_KEY,
			{ pumpingStations: [] },
		);
		const historyKey = [
			...PUMPING_STATIONS_QUERY_KEY,
			"zanjon-centrico",
			"history",
		] as const;
		const historyUnsubscribe = activate(queryClient, historyKey, {
			events: [],
		});
		vi.mocked(listPumpingStations).mockResolvedValue({ pumpingStations: [] });
		vi.mocked(listPumpingStationHistory).mockResolvedValue({
			events: [
				{
					id: "event-1",
					status: "running",
					createdAt: "2026-12-16T12:00:00.000Z",
				},
			],
		});

		await refreshRealtimeResource(queryClient, "pumping-stations");

		expect(listPumpingStations).toHaveBeenCalledWith(
			expect.any(AbortSignal),
			READ_OPTIONS,
		);
		expect(listPumpingStationHistory).toHaveBeenCalledWith(
			"zanjon-centrico",
			expect.any(AbortSignal),
			READ_OPTIONS,
		);
		expect(queryClient.getQueryData(historyKey)).toEqual({
			events: [
				{
					id: "event-1",
					status: "running",
					createdAt: "2026-12-16T12:00:00.000Z",
				},
			],
		});
		listUnsubscribe();
		historyUnsubscribe();
	});

	it("force-refreshes hydrometry and keeps cached data when the network fails", async () => {
		const queryClient = new QueryClient();
		const snapshot = {
			generatedAt: "2026-12-16T12:00:00.000Z",
			lastSyncAt: null,
			lastSuccessfulSyncAt: null,
			stations: [],
			upstreamTrends: [],
			referenceLevels: [],
		};
		const unsubscribe = activate(
			queryClient,
			HYDROMETRY_SNAPSHOT_QUERY_KEY,
			snapshot,
		);
		vi.mocked(getHydrometrySnapshot).mockRejectedValue(new Error("offline"));

		await expect(
			refreshRealtimeResource(queryClient, "hydrometry"),
		).resolves.toBeUndefined();
		expect(getHydrometrySnapshot).toHaveBeenCalledWith(
			expect.any(AbortSignal),
			READ_OPTIONS,
		);
		expect(queryClient.getQueryData(HYDROMETRY_SNAPSHOT_QUERY_KEY)).toEqual(
			snapshot,
		);
		unsubscribe();
	});

	it("force-refreshes an active weather query through the network-only path", async () => {
		const queryClient = new QueryClient();
		const initial = {
			generatedAt: "2026-12-16T12:00:00.000Z",
			lastSyncAt: null,
			lastSuccessfulSyncAt: null,
			cities: [],
		};
		const unsubscribe = activate(
			queryClient,
			WEATHER_SNAPSHOT_QUERY_KEY,
			initial,
		);
		vi.mocked(getWeatherSnapshot).mockResolvedValue(initial);

		await refreshRealtimeResource(queryClient, "weather");

		expect(getWeatherSnapshot).toHaveBeenCalledWith(
			expect.any(AbortSignal),
			READ_OPTIONS,
		);
		unsubscribe();
	});

	it("force-refreshes an active road closures query through the network-only path", async () => {
		const queryClient = new QueryClient();
		const initial = { roadClosures: [] };
		const unsubscribe = activate(
			queryClient,
			ROAD_CLOSURES_QUERY_KEY,
			initial,
		);
		vi.mocked(listRoadClosures).mockResolvedValue(initial);

		await refreshRealtimeResource(queryClient, "road-closures");

		expect(listRoadClosures).toHaveBeenCalledWith(
			expect.any(AbortSignal),
			READ_OPTIONS,
		);
		unsubscribe();
	});
});

describe("realtime refresh scheduler", () => {
	it("coalesces bursts and refreshes only requested/active resources", async () => {
		vi.useFakeTimers();
		const queryClient = new QueryClient();
		const unsubscribes = [
			activate(queryClient, MARKERS_QUERY_KEY, {
				markers: [],
				pendingModerationCount: 0,
			}),
			activate(queryClient, PUMPING_STATIONS_QUERY_KEY, {
				pumpingStations: [],
			}),
			activate(queryClient, HYDROMETRY_SNAPSHOT_QUERY_KEY, {
				generatedAt: "2026-12-16T12:00:00.000Z",
				lastSyncAt: null,
				lastSuccessfulSyncAt: null,
				stations: [],
				upstreamTrends: [],
				referenceLevels: [],
			}),
			activate(queryClient, WEATHER_SNAPSHOT_QUERY_KEY, {
				generatedAt: "2026-12-16T12:00:00.000Z",
				lastSyncAt: null,
				lastSuccessfulSyncAt: null,
				cities: [],
			}),
			activate(queryClient, ROAD_CLOSURES_QUERY_KEY, {
				roadClosures: [],
			}),
			activate(queryClient, SENTINEL_SNAPSHOT_QUERY_KEY, {
				generatedAt: "2026-12-16T12:00:00.000Z",
				configured: false,
				demoMode: false,
				retentionDays: 60,
				maxCloudCoverPct: 35,
				freshestSensor: null,
				sensors: {
					"sentinel-2": {
						sensor: "sentinel-2",
						syncStatus: "unconfigured",
						lastAttemptAt: null,
						lastSuccessAt: null,
						latestScanId: null,
						scans: [],
					},
					"sentinel-1": {
						sensor: "sentinel-1",
						syncStatus: "unconfigured",
						lastAttemptAt: null,
						lastSuccessAt: null,
						latestScanId: null,
						scans: [],
					},
				},
			}),
		];
		vi.mocked(listMarkers).mockResolvedValue({
			markers: [],
			pendingModerationCount: 0,
		});
		vi.mocked(listPumpingStations).mockResolvedValue({ pumpingStations: [] });
		vi.mocked(getHydrometrySnapshot).mockResolvedValue({
			generatedAt: "2026-12-16T12:00:00.000Z",
			lastSyncAt: null,
			lastSuccessfulSyncAt: null,
			stations: [],
			upstreamTrends: [],
			referenceLevels: [],
		});
		vi.mocked(getWeatherSnapshot).mockResolvedValue({
			generatedAt: "2026-12-16T12:00:00.000Z",
			lastSyncAt: null,
			lastSuccessfulSyncAt: null,
			cities: [],
		});
		vi.mocked(listRoadClosures).mockResolvedValue({ roadClosures: [] });
		vi.mocked(getSentinelSnapshot).mockResolvedValue({
			generatedAt: "2026-12-16T12:00:00.000Z",
			configured: false,
			demoMode: false,
			retentionDays: 60,
			maxCloudCoverPct: 35,
			freshestSensor: null,
			sensors: {
				"sentinel-2": {
					sensor: "sentinel-2",
					syncStatus: "unconfigured",
					lastAttemptAt: null,
					lastSuccessAt: null,
					latestScanId: null,
					scans: [],
				},
				"sentinel-1": {
					sensor: "sentinel-1",
					syncStatus: "unconfigured",
					lastAttemptAt: null,
					lastSuccessAt: null,
					latestScanId: null,
					scans: [],
				},
			},
		});

		const scheduler = createRealtimeRefreshScheduler(queryClient, {
			shouldRefresh: () => true,
		});
		scheduler.enqueue("markers");
		scheduler.enqueue("markers");
		scheduler.enqueue("pumping-stations");

		await vi.advanceTimersByTimeAsync(249);
		expect(listMarkers).not.toHaveBeenCalled();

		await vi.advanceTimersByTimeAsync(1);
		expect(listMarkers).toHaveBeenCalledTimes(1);
		expect(listPumpingStations).toHaveBeenCalledTimes(1);
		expect(getHydrometrySnapshot).not.toHaveBeenCalled();
		expect(getWeatherSnapshot).not.toHaveBeenCalled();
		expect(listRoadClosures).not.toHaveBeenCalled();

		scheduler.enqueueAll();
		await scheduler.flush();
		expect(listMarkers).toHaveBeenCalledTimes(2);
		expect(listPumpingStations).toHaveBeenCalledTimes(2);
		expect(getHydrometrySnapshot).toHaveBeenCalledTimes(1);
		expect(getWeatherSnapshot).toHaveBeenCalledTimes(1);
		expect(listRoadClosures).toHaveBeenCalledTimes(1);
		expect(getSentinelSnapshot).toHaveBeenCalledTimes(1);

		for (const unsubscribe of unsubscribes) {
			unsubscribe();
		}
		vi.useRealTimers();
	});

	it("drops pending refreshes when offline or hidden", async () => {
		const queryClient = new QueryClient();
		const unsubscribe = activate(queryClient, MARKERS_QUERY_KEY, {
			markers: [],
			pendingModerationCount: 0,
		});
		vi.mocked(listMarkers).mockResolvedValue({
			markers: [],
			pendingModerationCount: 0,
		});
		const scheduler = createRealtimeRefreshScheduler(queryClient, {
			shouldRefresh: () => false,
		});

		scheduler.enqueue("markers");
		await scheduler.flush();
		expect(listMarkers).not.toHaveBeenCalled();
		scheduler.cancel();
		unsubscribe();
	});
});
