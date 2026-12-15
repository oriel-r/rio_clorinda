import {
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	listPumpingStations,
	updatePumpingStationStatus,
} from "@/lib/api";
import type {
	PumpingStationListResponse,
	PumpingStationStatus,
} from "../../../shared/pumping-stations";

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
		onMutate: async ({ id, status }) => {
			await queryClient.cancelQueries({ queryKey: PUMPING_STATIONS_QUERY_KEY });
			const previous = queryClient.getQueryData<PumpingStationListResponse>(
				PUMPING_STATIONS_QUERY_KEY,
			);
			queryClient.setQueryData<PumpingStationListResponse>(
				PUMPING_STATIONS_QUERY_KEY,
				(current) => ({
					pumpingStations: (current?.pumpingStations ?? []).map((station) =>
						station.id === id ? { ...station, status } : station,
					),
				}),
			);
			return { previous };
		},
		onError: (_error, _variables, context) => {
			queryClient.setQueryData(PUMPING_STATIONS_QUERY_KEY, context?.previous);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: PUMPING_STATIONS_QUERY_KEY }),
	});
}
