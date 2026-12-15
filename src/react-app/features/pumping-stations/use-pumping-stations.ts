import {
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	listPumpingStationHistory,
	listPumpingStations,
	updatePumpingStationStatus,
} from "@/lib/api";
import type { PumpingStationStatus } from "../../../shared/pumping-stations";

export const PUMPING_STATIONS_QUERY_KEY = ["pumping-stations"] as const;
export const PUMPING_STATIONS_REFETCH_INTERVAL_MS = 60_000;

export function usePumpingStations() {
	return useQuery({
		queryKey: PUMPING_STATIONS_QUERY_KEY,
		queryFn: ({ signal }) => listPumpingStations(signal),
		select: (data) => data.pumpingStations,
		refetchInterval: PUMPING_STATIONS_REFETCH_INTERVAL_MS,
	});
}

export function usePumpingStationHistory(stationId: string | null) {
	return useQuery({
		queryKey: [...PUMPING_STATIONS_QUERY_KEY, stationId, "history"] as const,
		queryFn: ({ signal }) => listPumpingStationHistory(stationId ?? "", signal),
		enabled: stationId !== null,
		select: (data) => data.events,
	});
}

export function useUpdatePumpingStationStatus() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			id,
			status,
		}: {
			id: string;
			status: PumpingStationStatus;
		}) => updatePumpingStationStatus(id, status),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: PUMPING_STATIONS_QUERY_KEY }),
	});
}
