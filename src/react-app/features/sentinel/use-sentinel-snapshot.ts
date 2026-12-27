import { useQuery } from "@tanstack/react-query";
import { getSentinelSnapshot } from "@/lib/api";

export const SENTINEL_SNAPSHOT_QUERY_KEY = ["sentinel", "snapshot"] as const;

const SENTINEL_STALE_MS = 15 * 60 * 1000;
const SENTINEL_REFETCH_MS = 30 * 60 * 1000;
const SENTINEL_COLD_START_REFETCH_MS = 4 * 1000;

export function useSentinelSnapshot() {
	return useQuery({
		queryKey: SENTINEL_SNAPSHOT_QUERY_KEY,
		queryFn: ({ signal }) => getSentinelSnapshot(signal),
		staleTime: SENTINEL_STALE_MS,
		refetchInterval: (query) => {
			const data = query.state.data;
			const hasScans =
				(data?.sensors["sentinel-2"].scans.length ?? 0) > 0 ||
				(data?.sensors["sentinel-1"].scans.length ?? 0) > 0;
			return data?.configured && !hasScans
				? SENTINEL_COLD_START_REFETCH_MS
				: SENTINEL_REFETCH_MS;
		},
		refetchOnWindowFocus: false,
	});
}
