import type {
	ApiErrorResponse,
	HealthResponse,
	HelloResponse,
} from "../../shared/api";

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
	const response = await fetch(url, {
		headers: { Accept: "application/json" },
		signal,
	});

	if (!response.ok) {
		let message = `Error HTTP ${response.status}`;
		const body = (await response
			.json()
			.catch(() => null)) as Partial<ApiErrorResponse> | null;
		if (body?.error) {
			message = body.error;
		}
		throw new Error(message);
	}

	return (await response.json()) as T;
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
	return fetchJson<HealthResponse>("/api/health", signal);
}

export function getHello(signal?: AbortSignal): Promise<HelloResponse> {
	return fetchJson<HelloResponse>("/api/hello", signal);
}
