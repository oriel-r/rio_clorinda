import {
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useIsRealtimeConnected } from "@/features/realtime/realtime.store";
import {
	ApiClientError,
	createMarker,
	deleteMarker,
	listMarkers,
	moveMarker,
	preflightMarker,
	requestPresignedUploads,
	respondMarkerFollowUp,
	submitMarkerResolution,
	uploadImageToR2,
	verifyHuman,
} from "@/lib/api";
import { useConstrainedConnection } from "@/lib/use-constrained-connection";
import type { AllowedImageContentType } from "../../../shared/media";
import type {
	CreateMarkerBody,
	MarkerFollowUpAction,
	MarkerListResponse,
	MarkerPosition,
} from "../../../shared/markers";

export const MARKERS_QUERY_KEY = ["markers"] as const;
export const MARKERS_FALLBACK_REFETCH_INTERVAL_MS = 2 * 60_000;
export const MARKERS_CONSTRAINED_REFETCH_INTERVAL_MS = 5 * 60_000;
export const MARKERS_SAFETY_REFETCH_INTERVAL_MS = 15 * 60_000;
export const MARKERS_PENDING_MODERATION_INTERVAL_MS = 5_000;
export const MARKERS_PENDING_MODERATION_CONNECTED_INTERVAL_MS = 30_000;

export function useMarkers() {
	const { constrained } = useConstrainedConnection();
	const realtimeConnected = useIsRealtimeConnected();
	return useQuery({
		queryKey: MARKERS_QUERY_KEY,
		queryFn: ({ signal }) => listMarkers(signal),
		select: (data) => data.markers,
		// Photos under review keep the creator polling until they show up or get
		// purged; once realtime is connected, moderation events wake the list.
		refetchInterval: (query) => {
			if ((query.state.data?.pendingModerationCount ?? 0) > 0) {
				return realtimeConnected
					? MARKERS_PENDING_MODERATION_CONNECTED_INTERVAL_MS
					: MARKERS_PENDING_MODERATION_INTERVAL_MS;
			}
			if (realtimeConnected) {
				return MARKERS_SAFETY_REFETCH_INTERVAL_MS;
			}
			return constrained
				? MARKERS_CONSTRAINED_REFETCH_INTERVAL_MS
				: MARKERS_FALLBACK_REFETCH_INTERVAL_MS;
		},
	});
}

export class CaptchaRequiredError extends Error {
	constructor() {
		super("Necesitamos verificar que sos una persona para seguir publicando.");
		this.name = "CaptchaRequiredError";
	}
}

export function formatRetryWait(seconds?: number): string | null {
	if (!seconds || !Number.isFinite(seconds) || seconds <= 0) {
		return null;
	}
	const roundedSeconds = Math.ceil(seconds);
	if (roundedSeconds < 60) {
		return `${roundedSeconds} s`;
	}
	const minutes = Math.ceil(roundedSeconds / 60);
	if (minutes < 60) {
		return `${minutes} min`;
	}
	return `${Math.ceil(minutes / 60)} h`;
}

export class WriteLimitError extends Error {
	readonly retryAfterSeconds?: number;

	constructor(
		message = "Alcanzaste el límite de publicaciones por ahora.",
		retryAfterSeconds?: number,
	) {
		const wait = formatRetryWait(retryAfterSeconds);
		super(wait ? `${message} Esperá ${wait} antes de intentar de nuevo.` : message);
		this.name = "WriteLimitError";
		this.retryAfterSeconds = retryAfterSeconds;
	}
}

export function isCaptchaFailedError(error: unknown): boolean {
	return (
		error instanceof Error &&
		(error as Error & { code?: string }).code === "captcha_failed"
	);
}

export function mapMarkersApiError(error: unknown): unknown {
	if (!(error instanceof ApiClientError)) {
		return error;
	}
	switch (error.code) {
		case "captcha_required":
			return new CaptchaRequiredError();
		case "limit_reached":
		case "rate_limited":
			return new WriteLimitError(error.message, error.retryAfterSeconds);
		case "captcha_unavailable":
			return new Error(
				"No pudimos verificar que sos una persona en este momento. Probá de nuevo en unos minutos.",
			);
		default:
			return error;
	}
}

export interface CreateMarkerInput extends Omit<
	CreateMarkerBody,
	"images"
> {
	photos: File[];
	/** Set on the automatic retry right after a successful human verification. */
	humanVerified?: boolean;
}

function isAllowedContentType(
	value: string,
): value is AllowedImageContentType {
	return value === "image/webp" || value === "image/jpeg";
}

export function useCreateMarker() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async ({
			photos,
			humanVerified,
			...input
		}: CreateMarkerInput) => {
			if (!humanVerified) {
				let preflight;
				try {
					preflight = await preflightMarker({
						type: input.type,
						lng: input.lng,
						lat: input.lat,
						hasPhotos: photos.length > 0,
					});
				} catch (error) {
					throw mapMarkersApiError(error);
				}
				if (preflight.action === "captcha") {
					throw new CaptchaRequiredError();
				}
				if (preflight.action === "limit") {
					throw new WriteLimitError(
						"Alcanzaste el límite de publicaciones por hoy.",
						preflight.retryAfterSeconds,
					);
				}
			}
			const create = async (payload: CreateMarkerBody) => {
				try {
					return await createMarker(payload);
				} catch (error) {
					throw mapMarkersApiError(error);
				}
			};
			if (photos.length === 0) {
				return create({ ...input, images: undefined });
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
			let uploads;
			try {
				const response = await requestPresignedUploads(
					files.map(({ contentType, sizeBytes }) => ({
						contentType,
						sizeBytes,
					})),
				);
				uploads = response.uploads;
			} catch (error) {
				throw mapMarkersApiError(error);
			}
			await Promise.all(
				uploads.map((upload, index) => {
					const file = files[index].file;
					return uploadImageToR2(upload, file);
				}),
			);
			return create({
				...input,
				images: uploads.map((upload) => ({
					key: upload.key,
					contentType: upload.contentType,
				})),
			});
		},
		onSuccess: (created) => {
			if (created.moderationStatus === "pending") {
				// Hidden until approved: refetch so the pending counter starts polling.
				void queryClient.invalidateQueries({ queryKey: MARKERS_QUERY_KEY });
				return;
			}
			queryClient.setQueryData<MarkerListResponse>(
				MARKERS_QUERY_KEY,
				(current) => ({
					markers: [...(current?.markers ?? []), created],
					pendingModerationCount: current?.pendingModerationCount ?? 0,
				}),
			);
		},
	});
}

export function useHumanVerification() {
	return useMutation({
		mutationFn: async (turnstileToken: string) => {
			try {
				return await verifyHuman(turnstileToken);
			} catch (error) {
				throw mapMarkersApiError(error);
			}
		},
	});
}

export function useMoveMarker() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ id, position }: { id: string; position: MarkerPosition }) =>
			moveMarker(id, position).catch((error: unknown) => {
				throw mapMarkersApiError(error);
			}),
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
					pendingModerationCount: current?.pendingModerationCount ?? 0,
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

export function useSubmitMarkerResolution() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: async ({ id, photo }: { id: string; photo: File }) => {
			if (!isAllowedContentType(photo.type)) {
				throw new Error("La foto debe estar procesada como WebP o JPEG");
			}
			let upload;
			try {
				const response = await requestPresignedUploads([
					{ contentType: photo.type, sizeBytes: photo.size },
				]);
				upload = response.uploads[0];
			} catch (error) {
				throw mapMarkersApiError(error);
			}
			if (!upload) {
				throw new Error("No se pudo preparar la subida de la foto.");
			}
			await uploadImageToR2(upload, photo);
			try {
				return await submitMarkerResolution(id, {
					image: {
						key: upload.key,
						contentType: upload.contentType,
					},
				});
			} catch (error) {
				throw mapMarkersApiError(error);
			}
		},
		onSuccess: (updated) => {
			queryClient.setQueryData<MarkerListResponse>(
				MARKERS_QUERY_KEY,
				(current) => ({
					markers: (current?.markers ?? []).map((marker) =>
						marker.id === updated.id ? updated : marker,
					),
					pendingModerationCount: current?.pendingModerationCount ?? 0,
				}),
			);
			void queryClient.invalidateQueries({ queryKey: MARKERS_QUERY_KEY });
		},
	});
}

export function useRespondMarkerFollowUp() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			id,
			action,
		}: {
			id: string;
			action: MarkerFollowUpAction;
		}) =>
			respondMarkerFollowUp(id, { action }).catch((error: unknown) => {
				throw mapMarkersApiError(error);
			}),
		onSuccess: (updated) => {
			queryClient.setQueryData<MarkerListResponse>(
				MARKERS_QUERY_KEY,
				(current) => ({
					markers: (current?.markers ?? []).map((marker) =>
						marker.id === updated.id ? updated : marker,
					),
					pendingModerationCount: current?.pendingModerationCount ?? 0,
				}),
			);
			void queryClient.invalidateQueries({ queryKey: MARKERS_QUERY_KEY });
		},
	});
}

export function useDeleteMarker() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) =>
			deleteMarker(id).catch((error: unknown) => {
				throw mapMarkersApiError(error);
			}),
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
					pendingModerationCount: current?.pendingModerationCount ?? 0,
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
