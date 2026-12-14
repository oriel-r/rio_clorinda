import { useQuery } from "@tanstack/react-query";
import { getHydrometrySnapshot } from "@/lib/api";

export const HYDROMETRY_SNAPSHOT_QUERY_KEY = ["hydrometry", "snapshot"] as const;
export const HYDROMETRY_SNAPSHOT_STALE_TIME_MS = 60_000;
export const HYDROMETRY_SNAPSHOT_REFETCH_INTERVAL_MS = 5 * 60_000;

export function useHydrometrySnapshot() {
	return useQuery({
		queryKey: HYDROMETRY_SNAPSHOT_QUERY_KEY,
		queryFn: ({ signal }) => getHydrometrySnapshot(signal),
		staleTime: HYDROMETRY_SNAPSHOT_STALE_TIME_MS,
		refetchInterval: HYDROMETRY_SNAPSHOT_REFETCH_INTERVAL_MS,
	});
}
