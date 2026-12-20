import { useQuery } from "@tanstack/react-query";
import { useIsRealtimeConnected } from "@/features/realtime/realtime.store";
import { getWeatherSnapshot } from "@/lib/api";

export const WEATHER_SNAPSHOT_QUERY_KEY = ["weather", "snapshot"] as const;
export const WEATHER_SNAPSHOT_STALE_TIME_MS = 60_000;
export const WEATHER_SNAPSHOT_REFETCH_INTERVAL_MS = 60_000;
export const WEATHER_SNAPSHOT_SAFETY_REFETCH_INTERVAL_MS = 5 * 60_000;

export function useWeatherSnapshot() {
	const realtimeConnected = useIsRealtimeConnected();
	return useQuery({
		queryKey: WEATHER_SNAPSHOT_QUERY_KEY,
		queryFn: ({ signal }) => getWeatherSnapshot(signal),
		staleTime: WEATHER_SNAPSHOT_STALE_TIME_MS,
		refetchInterval: realtimeConnected
			? WEATHER_SNAPSHOT_SAFETY_REFETCH_INTERVAL_MS
			: WEATHER_SNAPSHOT_REFETCH_INTERVAL_MS,
		refetchOnWindowFocus: true,
		refetchOnReconnect: true,
	});
}
