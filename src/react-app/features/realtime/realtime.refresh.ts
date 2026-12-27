import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { RealtimeResource } from "../../../shared/realtime";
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

export const REALTIME_REFRESH_COALESCE_MS = 250;

export const REALTIME_RESOURCES = [
	"markers",
	"pumping-stations",
	"hydrometry",
	"weather",
	"road-closures",
	"sentinel",
] as const satisfies readonly RealtimeResource[];

const READ_OPTIONS = { bypassServiceWorkerCache: true } as const;

async function refreshActiveQuery(
	queryClient: QueryClient,
	queryKey: QueryKey,
	queryFn: (signal?: AbortSignal) => Promise<unknown>,
): Promise<void> {
	const activeQueries = queryClient.getQueryCache().findAll({
		queryKey,
		exact: true,
		type: "active",
	});
	if (activeQueries.length === 0) {
		return;
	}
	await queryClient.cancelQueries({ queryKey, exact: true });
	try {
		await queryClient.fetchQuery({
			queryKey,
			queryFn: ({ signal }) => queryFn(signal),
			staleTime: 0,
			retry: false,
		});
	} catch {
		// The authoritative read failed on a weak connection; polling and the next
		// reconnect/resync will recover it without clearing cached data.
	}
}

async function refreshPumpingStations(queryClient: QueryClient): Promise<void> {
	await refreshActiveQuery(
		queryClient,
		PUMPING_STATIONS_QUERY_KEY,
		(signal) => listPumpingStations(signal, READ_OPTIONS),
	);
	const activeQueries = queryClient.getQueryCache().findAll({
		queryKey: PUMPING_STATIONS_QUERY_KEY,
		type: "active",
	});
	for (const query of activeQueries) {
		const stationId = query.queryKey[1];
		if (
			query.queryKey.length !== 3 ||
			query.queryKey[2] !== "history" ||
			typeof stationId !== "string"
		) {
			continue;
		}
		await refreshActiveQuery(queryClient, query.queryKey, (signal) =>
			listPumpingStationHistory(stationId, signal, READ_OPTIONS),
		);
	}
}

export async function refreshRealtimeResource(
	queryClient: QueryClient,
	resource: RealtimeResource,
): Promise<void> {
	switch (resource) {
		case "markers":
			await refreshActiveQuery(queryClient, MARKERS_QUERY_KEY, (signal) =>
				listMarkers(signal, READ_OPTIONS),
			);
			return;
		case "pumping-stations":
			await refreshPumpingStations(queryClient);
			return;
		case "hydrometry":
			await refreshActiveQuery(
				queryClient,
				HYDROMETRY_SNAPSHOT_QUERY_KEY,
				(signal) => getHydrometrySnapshot(signal, READ_OPTIONS),
			);
			return;
		case "weather":
			await refreshActiveQuery(
				queryClient,
				WEATHER_SNAPSHOT_QUERY_KEY,
				(signal) => getWeatherSnapshot(signal, READ_OPTIONS),
			);
			return;
		case "road-closures":
			await refreshActiveQuery(
				queryClient,
				ROAD_CLOSURES_QUERY_KEY,
				(signal) => listRoadClosures(signal, READ_OPTIONS),
			);
			return;
		case "sentinel":
			await refreshActiveQuery(
				queryClient,
				SENTINEL_SNAPSHOT_QUERY_KEY,
				(signal) => getSentinelSnapshot(signal, READ_OPTIONS),
			);
	}
}

export interface RealtimeRefreshSchedulerOptions {
	delayMs?: number;
	shouldRefresh?: () => boolean;
}

export interface RealtimeRefreshScheduler {
	enqueue(resource: RealtimeResource): void;
	enqueueAll(): void;
	flush(): Promise<void>;
	cancel(): void;
}

function defaultShouldRefresh(): boolean {
	if (typeof navigator !== "undefined" && navigator.onLine === false) {
		return false;
	}
	if (
		typeof document !== "undefined" &&
		document.visibilityState !== "visible"
	) {
		return false;
	}
	return true;
}

export function createRealtimeRefreshScheduler(
	queryClient: QueryClient,
	options: RealtimeRefreshSchedulerOptions = {},
): RealtimeRefreshScheduler {
	const delayMs = options.delayMs ?? REALTIME_REFRESH_COALESCE_MS;
	const shouldRefresh = options.shouldRefresh ?? defaultShouldRefresh;
	const pending = new Set<RealtimeResource>();
	let timer: ReturnType<typeof setTimeout> | null = null;

	const clearTimer = () => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	};

	const flush = async (): Promise<void> => {
		clearTimer();
		if (pending.size === 0) {
			return;
		}
		const resources = [...pending];
		pending.clear();
		if (!shouldRefresh()) {
			return;
		}
		await Promise.allSettled(
			resources.map((resource) =>
				refreshRealtimeResource(queryClient, resource),
			),
		);
	};

	const schedule = () => {
		if (timer !== null) {
			return;
		}
		timer = setTimeout(() => {
			timer = null;
			void flush();
		}, delayMs);
	};

	return {
		enqueue(resource) {
			pending.add(resource);
			schedule();
		},
		enqueueAll() {
			for (const resource of REALTIME_RESOURCES) {
				pending.add(resource);
			}
			schedule();
		},
		async flush() {
			await flush();
		},
		cancel() {
			clearTimer();
			pending.clear();
		},
	};
}
