import {
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { createMarker, deleteMarker, listMarkers, moveMarker } from "@/lib/api";
import type {
	CreateMarkerBody,
	MarkerListResponse,
	MarkerPosition,
} from "../../../shared/markers";

export const MARKERS_QUERY_KEY = ["markers"] as const;

export function useMarkers() {
	return useQuery({
		queryKey: MARKERS_QUERY_KEY,
		queryFn: ({ signal }) => listMarkers(signal),
		select: (data) => data.markers,
	});
}

export function useCreateMarker() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: CreateMarkerBody) => createMarker(input),
		onSuccess: (created) => {
			queryClient.setQueryData<MarkerListResponse>(
				MARKERS_QUERY_KEY,
				(current) => ({ markers: [...(current?.markers ?? []), created] }),
			);
		},
	});
}

export function useMoveMarker() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ id, position }: { id: string; position: MarkerPosition }) =>
			moveMarker(id, position),
		onMutate: async ({ id, position }) => {
			await queryClient.cancelQueries({ queryKey: MARKERS_QUERY_KEY });
			const previous =
				queryClient.getQueryData<MarkerListResponse>(MARKERS_QUERY_KEY);
			queryClient.setQueryData<MarkerListResponse>(
				MARKERS_QUERY_KEY,
				(current) => ({
					markers: (current?.markers ?? []).map((marker) =>
						marker.id === id ? { ...marker, ...position } : marker,
					),
				}),
			);
			return { previous };
		},
		onError: (_error, _variables, context) => {
			queryClient.setQueryData(MARKERS_QUERY_KEY, context?.previous);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: MARKERS_QUERY_KEY }),
	});
}

export function useDeleteMarker() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => deleteMarker(id),
		onMutate: async (id) => {
			await queryClient.cancelQueries({ queryKey: MARKERS_QUERY_KEY });
			const previous =
				queryClient.getQueryData<MarkerListResponse>(MARKERS_QUERY_KEY);
			queryClient.setQueryData<MarkerListResponse>(
				MARKERS_QUERY_KEY,
				(current) => ({
					markers: (current?.markers ?? []).filter(
						(marker) => marker.id !== id,
					),
				}),
			);
			return { previous };
		},
		onError: (_error, _id, context) => {
			queryClient.setQueryData(MARKERS_QUERY_KEY, context?.previous);
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: MARKERS_QUERY_KEY }),
	});
}
