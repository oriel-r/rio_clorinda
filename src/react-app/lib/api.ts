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
		try {
			const body = (await response.json()) as Partial<ApiErrorResponse>;
			if (body.error) {
				message = body.error;
			}
		} catch {
			// Preserve HTTP status fallback when body is not JSON.
		}
		throw new Error(message);
	}

	return (await response.json()) as T;
}

/** Queries the Worker health endpoint. */
export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
	return fetchJson<HealthResponse>("/api/health", signal);
}

/** Queries the greeting endpoint from the Hono API. */
export function getHello(signal?: AbortSignal): Promise<HelloResponse> {
	return fetchJson<HelloResponse>("/api/hello", signal);
}
