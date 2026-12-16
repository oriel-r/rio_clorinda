import type { z } from "zod";
import {
	apiErrorResponseSchema,
	type HealthResponse,
	type HelloResponse,
	type HydrometrySnapshotResponse,
	healthResponseSchema,
	helloResponseSchema,
	hydrometrySnapshotResponseSchema,
	type SystemSettingResponse,
	systemSettingResponseSchema,
} from "../../shared/api";
import {
	type CreateMarkerBody,
	type MarkerListResponse,
	type MarkerPosition,
	type MarkerResponse,
	type MarkerStatus,
	markerListResponseSchema,
	markerResponseSchema,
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
	type PresignedUploadRequest,
	type PresignedUploadResponse,
	type PresignedUploadResponseItem,
	presignedUploadResponseSchema,
} from "../../shared/media";

async function fetchJson<T>(
	url: string,
	schema: z.ZodType<T>,
	init?: RequestInit,
): Promise<T> {
	const response = await fetch(url, {
		...init,
		headers: {
			Accept: "application/json",
			...init?.headers,
		},
	});

	if (!response.ok) {
		let message = `Error HTTP ${response.status}`;
		const rawBody = await response.json().catch(() => null);
		const parsed = apiErrorResponseSchema.safeParse(rawBody);
		if (parsed.success) {
			message = parsed.data.error;
		}
		throw new Error(message);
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

export function getHydrometrySnapshot(
	signal?: AbortSignal,
): Promise<HydrometrySnapshotResponse> {
	return fetchJson(
		"/api/hydrometry/snapshot",
		hydrometrySnapshotResponseSchema,
		{ signal },
	);
}

const JSON_HEADERS = { "Content-Type": "application/json" };

export function listMarkers(signal?: AbortSignal): Promise<MarkerListResponse> {
	return fetchJson("/api/markers", markerListResponseSchema, { signal });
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

export function updateMarkerStatus(
	id: string,
	status: MarkerStatus,
): Promise<MarkerResponse> {
	return fetchJson(
		`/api/markers/${encodeURIComponent(id)}`,
		markerResponseSchema,
		{
			method: "PATCH",
			headers: JSON_HEADERS,
			body: JSON.stringify({ status }),
		},
	);
}

export function listPumpingStations(
	signal?: AbortSignal,
): Promise<PumpingStationListResponse> {
	return fetchJson("/api/pumping-stations", pumpingStationListResponseSchema, {
		signal,
	});
}

export function listPumpingStationHistory(
	id: string,
	signal?: AbortSignal,
): Promise<PumpingStationHistoryResponse> {
	return fetchJson(
		`/api/pumping-stations/${encodeURIComponent(id)}/history`,
		pumpingStationHistoryResponseSchema,
		{ signal },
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
		headers: { "Content-Type": upload.contentType },
		body: file,
	});
	if (!response.ok) {
		throw new Error(
			`No se pudo subir la foto (error HTTP ${response.status})`,
		);
	}
}

export async function deleteMarker(id: string): Promise<void> {
	const response = await fetch(`/api/markers/${encodeURIComponent(id)}`, {
		method: "DELETE",
	});
	if (!response.ok) {
		const rawBody = await response.json().catch(() => null);
		const parsed = apiErrorResponseSchema.safeParse(rawBody);
		throw new Error(
			parsed.success ? parsed.data.error : `Error HTTP ${response.status}`,
		);
	}
}
