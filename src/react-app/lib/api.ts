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
