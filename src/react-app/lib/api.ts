import type { z } from "zod";
import {
	apiErrorResponseSchema,
	type HealthResponse,
	type HelloResponse,
	type HydrometrySnapshotResponse,
	healthResponseSchema,
	helloResponseSchema,
	hydrometrySnapshotResponseSchema,
	type SentinelSnapshotResponse,
	sentinelSnapshotResponseSchema,
	type SystemSettingResponse,
	systemSettingResponseSchema,
	type WeatherSnapshotResponse,
	weatherSnapshotResponseSchema,
} from "../../shared/api";
import {
	type CreateMarkerBody,
	humanVerificationResponseSchema,
	type HumanVerificationResponse,
	type MarkerListResponse,
	type MarkerPosition,
	type MarkerResponse,
	markerListResponseSchema,
	markerResponseSchema,
	reportPreflightResponseSchema,
	type ReportPreflightRequest,
	type ReportPreflightResponse,
	type RespondMarkerFollowUpBody,
	type SubmitMarkerResolutionBody,
} from "../../shared/markers";
import {
	type PumpingStationHistoryResponse,
	type PumpingStationListResponse,
	type PumpingStationResponse,
	type PumpingStationStatus,
	pumpingStationHistoryResponseSchema,
	pumpingStationListResponseSchema,
	pumpingStationResponseSchema,
} from "../../shared/pumping-stations";
import {
	type EvacuationCenterListResponse,
	evacuationCenterListResponseSchema,
} from "../../shared/evacuation-centers";
import {
	type RoadClosureListResponse,
	roadClosureListResponseSchema,
} from "../../shared/road-closures";
import {
	type PresignedUploadRequest,
	type PresignedUploadResponse,
	type PresignedUploadResponseItem,
	presignedUploadResponseSchema,
} from "../../shared/media";
import {
	REALTIME_FORCE_NETWORK_HEADER,
	REALTIME_FORCE_NETWORK_HEADER_VALUE,
} from "../../shared/realtime";
import {
	type PushConfigResponse,
	pushConfigResponseSchema,
	type PushSubscriptionResponse,
	pushSubscriptionResponseSchema,
	type UpsertPushSubscriptionBody,
} from "../../shared/notifications";

export class ApiClientError extends Error {
	readonly status: number;
	readonly code?: string;
	readonly retryAfterSeconds?: number;

	constructor(
		message: string,
		options: {
			status: number;
			code?: string;
			retryAfterSeconds?: number;
		},
	) {
		super(message);
		this.name = "ApiClientError";
		this.status = options.status;
		this.code = options.code;
		this.retryAfterSeconds = options.retryAfterSeconds;
	}
}

function parseRetryAfterSeconds(response: Response): number | undefined {
	const header = response.headers.get("retry-after")?.trim();
	if (!header) {
		return undefined;
	}
	const seconds = Number(header);
	if (Number.isFinite(seconds) && seconds > 0) {
		return Math.ceil(seconds);
	}
	const retryAt = Date.parse(header);
	if (Number.isFinite(retryAt)) {
		const diffSeconds = Math.ceil((retryAt - Date.now()) / 1000);
		return diffSeconds > 0 ? diffSeconds : undefined;
	}
	return undefined;
}

export async function toApiClientError(
	response: Response,
	fallbackMessage = `Error HTTP ${response.status}`,
): Promise<ApiClientError> {
	let message = fallbackMessage;
	let code: string | undefined;
	let retryAfterSeconds = parseRetryAfterSeconds(response);
	const rawBody = await response.json().catch(() => null);
	const parsed = apiErrorResponseSchema.safeParse(rawBody);
	if (parsed.success) {
		message = parsed.data.error;
		code = parsed.data.code;
		retryAfterSeconds = parsed.data.retryAfterSeconds ?? retryAfterSeconds;
	}
	return new ApiClientError(message, {
		status: response.status,
		code,
		retryAfterSeconds,
	});
}

async function fetchJson<T>(
	url: string,
	schema: z.ZodType<T>,
	init?: RequestInit,
): Promise<T> {
	const response = await fetch(url, {
		...init,
		credentials: "same-origin",
		headers: {
			Accept: "application/json",
			...init?.headers,
		},
	});

	if (!response.ok) {
		throw await toApiClientError(response);
	}

	return schema.parse(await response.json());
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
	return fetchJson("/api/health", healthResponseSchema, { signal });
}

export function getHello(signal?: AbortSignal): Promise<HelloResponse> {
	return fetchJson("/api/hello", helloResponseSchema, { signal });
}

export function getSystemSetting(
	key: string,
	signal?: AbortSignal,
): Promise<SystemSettingResponse> {
	return fetchJson(
		`/api/settings/${encodeURIComponent(key)}`,
		systemSettingResponseSchema,
		{ signal },
	);
}

export function upsertSystemSetting(
	key: string,
	value: string,
	signal?: AbortSignal,
): Promise<SystemSettingResponse> {
	return fetchJson(
		`/api/settings/${encodeURIComponent(key)}`,
		systemSettingResponseSchema,
		{
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ value }),
			signal,
		},
	);
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export interface ApiReadOptions {
	/** Skip Workbox NetworkFirst cache fallback for this authoritative refresh. */
	bypassServiceWorkerCache?: boolean;
}

function buildReadInit(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): RequestInit {
	const init: RequestInit = { signal };
	if (options?.bypassServiceWorkerCache) {
		init.headers = {
			[REALTIME_FORCE_NETWORK_HEADER]: REALTIME_FORCE_NETWORK_HEADER_VALUE,
		};
	}
	return init;
}

export function getHydrometrySnapshot(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<HydrometrySnapshotResponse> {
	return fetchJson(
		"/api/hydrometry/snapshot",
		hydrometrySnapshotResponseSchema,
		buildReadInit(signal, options),
	);
}

export function getWeatherSnapshot(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<WeatherSnapshotResponse> {
	return fetchJson(
		"/api/weather/snapshot",
		weatherSnapshotResponseSchema,
		buildReadInit(signal, options),
	);
}

export function getSentinelSnapshot(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<SentinelSnapshotResponse> {
	return fetchJson(
		"/api/sentinel/snapshot",
		sentinelSnapshotResponseSchema,
		buildReadInit(signal, options),
	);
}

export function listMarkers(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<MarkerListResponse> {
	return fetchJson("/api/markers", markerListResponseSchema, {
		...buildReadInit(signal, options),
	});
}

export function preflightMarker(
	input: ReportPreflightRequest,
): Promise<ReportPreflightResponse> {
	return fetchJson("/api/markers/preflight", reportPreflightResponseSchema, {
		method: "POST",
		headers: JSON_HEADERS,
		body: JSON.stringify(input),
	});
}

export function verifyHuman(
	turnstileToken: string,
): Promise<HumanVerificationResponse> {
	return fetchJson(
		"/api/markers/human-verification",
		humanVerificationResponseSchema,
		{
			method: "POST",
			headers: JSON_HEADERS,
			body: JSON.stringify({ turnstileToken }),
		},
	);
}

export function createMarker(input: CreateMarkerBody): Promise<MarkerResponse> {
	return fetchJson("/api/markers", markerResponseSchema, {
		method: "POST",
		headers: JSON_HEADERS,
		body: JSON.stringify(input),
	});
}

export function moveMarker(
	id: string,
	position: MarkerPosition,
): Promise<MarkerResponse> {
	return fetchJson(
		`/api/markers/${encodeURIComponent(id)}`,
		markerResponseSchema,
		{
			method: "PATCH",
			headers: JSON_HEADERS,
			body: JSON.stringify(position),
		},
	);
}

export function submitMarkerResolution(
	id: string,
	input: SubmitMarkerResolutionBody,
): Promise<MarkerResponse> {
	return fetchJson(
		`/api/markers/${encodeURIComponent(id)}/resolution`,
		markerResponseSchema,
		{
			method: "POST",
			headers: JSON_HEADERS,
			body: JSON.stringify(input),
		},
	);
}

export function respondMarkerFollowUp(
	id: string,
	input: RespondMarkerFollowUpBody,
): Promise<MarkerResponse> {
	return fetchJson(
		`/api/markers/${encodeURIComponent(id)}/follow-up`,
		markerResponseSchema,
		{
			method: "POST",
			headers: JSON_HEADERS,
			body: JSON.stringify(input),
		},
	);
}

export function listPumpingStations(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<PumpingStationListResponse> {
	return fetchJson(
		"/api/pumping-stations",
		pumpingStationListResponseSchema,
		{ ...buildReadInit(signal, options) },
	);
}

export function listPumpingStationHistory(
	id: string,
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<PumpingStationHistoryResponse> {
	return fetchJson(
		`/api/pumping-stations/${encodeURIComponent(id)}/history`,
		pumpingStationHistoryResponseSchema,
		{ ...buildReadInit(signal, options) },
	);
}

export function updatePumpingStationStatus(
	id: string,
	status: PumpingStationStatus,
): Promise<PumpingStationResponse> {
	return fetchJson(
		`/api/pumping-stations/${encodeURIComponent(id)}`,
		pumpingStationResponseSchema,
		{
			method: "PATCH",
			headers: JSON_HEADERS,
			body: JSON.stringify({ status }),
		},
	);
}

export function listEvacuationCenters(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<EvacuationCenterListResponse> {
	return fetchJson(
		"/api/evacuation-centers",
		evacuationCenterListResponseSchema,
		{ ...buildReadInit(signal, options) },
	);
}

export function listRoadClosures(
	signal?: AbortSignal,
	options?: ApiReadOptions,
): Promise<RoadClosureListResponse> {
	return fetchJson("/api/road-closures", roadClosureListResponseSchema, {
		...buildReadInit(signal, options),
	});
}

export function requestPresignedUploads(
	items: PresignedUploadRequest["items"],
): Promise<PresignedUploadResponse> {
	return fetchJson("/api/media/presign", presignedUploadResponseSchema, {
		method: "POST",
		headers: JSON_HEADERS,
		body: JSON.stringify({ items }),
	});
}

export async function uploadImageToR2(
	upload: PresignedUploadResponseItem,
	file: Blob,
): Promise<void> {
	const response = await fetch(upload.url, {
		method: "PUT",
		credentials: "omit",
		headers: { "Content-Type": upload.contentType },
		body: file,
	});
	if (!response.ok) {
		throw await toApiClientError(
			response,
			`No se pudo subir la foto (error HTTP ${response.status})`,
		);
	}
}

export async function deleteMarker(id: string): Promise<void> {
	const response = await fetch(`/api/markers/${encodeURIComponent(id)}`, {
		method: "DELETE",
		credentials: "same-origin",
	});
	if (!response.ok) {
		throw await toApiClientError(response);
	}
}

export function getNotificationsConfig(
	signal?: AbortSignal,
): Promise<PushConfigResponse> {
	return fetchJson("/api/notifications/config", pushConfigResponseSchema, {
		signal,
	});
}

export function upsertPushSubscription(
	body: UpsertPushSubscriptionBody,
): Promise<PushSubscriptionResponse> {
	return fetchJson(
		"/api/notifications/subscriptions",
		pushSubscriptionResponseSchema,
		{
			method: "PUT",
			headers: JSON_HEADERS,
			body: JSON.stringify(body),
		},
	);
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
	const response = await fetch("/api/notifications/subscriptions", {
		method: "DELETE",
		credentials: "same-origin",
		headers: JSON_HEADERS,
		body: JSON.stringify({ endpoint }),
	});
	if (!response.ok) {
		throw await toApiClientError(response);
	}
}
