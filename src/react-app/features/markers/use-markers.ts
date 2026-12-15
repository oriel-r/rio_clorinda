import {
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	createMarker,
	deleteMarker,
	listMarkers,
	moveMarker,
	requestPresignedUploads,
	updateMarkerStatus,
	uploadImageToR2,
} from "@/lib/api";
import type {
	AllowedImageContentType,
} from "../../../shared/media";
import type {
	CreateMarkerBody,
	MarkerListResponse,
	MarkerPosition,
	MarkerStatus,
} from "../../../shared/markers";

export const MARKERS_QUERY_KEY = ["markers"] as const;

export function useMarkers() {
	return useQuery({
		queryKey: MARKERS_QUERY_KEY,
		queryFn: ({ signal }) => listMarkers(signal),
		select: (data) => data.markers,
	});
}

export interface CreateMarkerInput extends Omit<
	CreateMarkerBody,
	"images"
> {
	photos: File[];
}

function isAllowedContentType(
	value: string,
): value is AllowedImageContentType {
	return value === "image/webp" || value === "image/jpeg";
}

export function useCreateMarker() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async ({ photos, ...input }: CreateMarkerInput) => {
			if (photos.length === 0) {
				return createMarker({ ...input, images: undefined });
			}
			const files = photos.map((photo) => {
				if (!isAllowedContentType(photo.type)) {
					throw new Error("La foto debe estar procesada como WebP o JPEG");
				}
				return {
					file: photo,
					contentType: photo.type,
					sizeBytes: photo.size,
				};
			});
			const { uploads } = await requestPresignedUploads(
				files.map(({ contentType, sizeBytes }) => ({
					contentType,
					sizeBytes,
				})),
			);
			await Promise.all(
				uploads.map((upload, index) => {
					const file = files[index].file;
					return uploadImageToR2(upload, file);
				}),
			);
			return createMarker({
				...input,
				images: uploads.map((upload) => ({
					key: upload.key,
					contentType: upload.contentType,
				})),
			});
		},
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

export function useUpdateMarkerStatus() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ id, status }: { id: string; status: MarkerStatus }) =>
			updateMarkerStatus(id, status),
		onMutate: async ({ id, status }) => {
			await queryClient.cancelQueries({ queryKey: MARKERS_QUERY_KEY });
			const previous =
				queryClient.getQueryData<MarkerListResponse>(MARKERS_QUERY_KEY);
			queryClient.setQueryData<MarkerListResponse>(
				MARKERS_QUERY_KEY,
				(current) => ({
					markers: (current?.markers ?? []).map((marker) =>
						marker.id === id ? { ...marker, status } : marker,
					),
				}),
			);
			return { previous };
		},
		onError: (_error, _variables, context) => {
			queryClient.setQueryData(MARKERS_QUERY_KEY, context?.previous);
		},
		onSettled: () => {
			void queryClient.invalidateQueries({ queryKey: MARKERS_QUERY_KEY });
		},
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
