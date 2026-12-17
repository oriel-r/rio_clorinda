import { useQuery } from "@tanstack/react-query";
import { useIsRealtimeConnected } from "@/features/realtime/realtime.store";
import { listEvacuationCenters } from "@/lib/api";
import { useConstrainedConnection } from "@/lib/use-constrained-connection";

export const EVACUATION_CENTERS_QUERY_KEY = ["evacuation-centers"] as const;
export const EVACUATION_CENTERS_REFETCH_INTERVAL_MS = 5 * 60_000;
export const EVACUATION_CENTERS_REFETCH_INTERVAL_CONSTRAINED_MS = 15 * 60_000;
export const EVACUATION_CENTERS_SAFETY_REFETCH_INTERVAL_MS = 30 * 60_000;

export function useEvacuationCenters() {
	const { constrained } = useConstrainedConnection();
	const realtimeConnected = useIsRealtimeConnected();
	return useQuery({
		queryKey: EVACUATION_CENTERS_QUERY_KEY,
		queryFn: ({ signal }) => listEvacuationCenters(signal),
		select: (data) => data.evacuationCenters,
		refetchInterval: realtimeConnected
			? EVACUATION_CENTERS_SAFETY_REFETCH_INTERVAL_MS
			: constrained
				? EVACUATION_CENTERS_REFETCH_INTERVAL_CONSTRAINED_MS
				: EVACUATION_CENTERS_REFETCH_INTERVAL_MS,
	});
}
