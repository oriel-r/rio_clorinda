import { useQuery } from "@tanstack/react-query";
import { useIsRealtimeConnected } from "@/features/realtime/realtime.store";
import { listRoadClosures } from "@/lib/api";
import { useConstrainedConnection } from "@/lib/use-constrained-connection";

export const ROAD_CLOSURES_QUERY_KEY = ["road-closures"] as const;
export const ROAD_CLOSURES_REFETCH_INTERVAL_MS = 5 * 60_000;
export const ROAD_CLOSURES_REFETCH_INTERVAL_CONSTRAINED_MS = 15 * 60_000;
export const ROAD_CLOSURES_SAFETY_REFETCH_INTERVAL_MS = 30 * 60_000;

export function useRoadClosures() {
	const { constrained } = useConstrainedConnection();
	const realtimeConnected = useIsRealtimeConnected();
	return useQuery({
		queryKey: ROAD_CLOSURES_QUERY_KEY,
		queryFn: ({ signal }) => listRoadClosures(signal),
		select: (data) => data.roadClosures,
		refetchInterval: realtimeConnected
			? ROAD_CLOSURES_SAFETY_REFETCH_INTERVAL_MS
			: constrained
				? ROAD_CLOSURES_REFETCH_INTERVAL_CONSTRAINED_MS
				: ROAD_CLOSURES_REFETCH_INTERVAL_MS,
	});
}
