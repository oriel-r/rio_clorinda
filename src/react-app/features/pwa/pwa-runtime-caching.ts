import {
	REALTIME_FORCE_NETWORK_HEADER,
	REALTIME_FORCE_NETWORK_HEADER_VALUE,
} from "../../../shared/realtime.ts";

export interface PwaDeploymentEnv {
	VITE_MAP_PMTILES_URL?: string;
	VITE_MAP_GLYPHS_URL?: string;
	VITE_MAP_SPRITE_BASE_URL?: string;
	MEDIA_PUBLIC_BASE_URL?: string;
}

export interface PwaDeploymentOrigins {
	mapOrigins: string[];
	mediaOrigins: string[];
	preconnectOrigins: string[];
}

function parseHttpOrigin(value: string | undefined): string | null {
	const trimmed = value?.trim();
	if (!trimmed) {
		return null;
	}
	try {
		const url = new URL(trimmed);
		if (url.protocol !== "http:" && url.protocol !== "https:") {
			return null;
		}
		return url.origin;
	} catch {
		return null;
	}
}

function uniqueOrigins(values: Array<string | null>): string[] {
	return [...new Set(values.filter((value): value is string => value !== null))];
}

export function resolvePwaDeploymentOrigins(
	env: PwaDeploymentEnv,
): PwaDeploymentOrigins {
	const mapOrigins = uniqueOrigins([
		parseHttpOrigin(env.VITE_MAP_PMTILES_URL),
		parseHttpOrigin(env.VITE_MAP_GLYPHS_URL),
		parseHttpOrigin(env.VITE_MAP_SPRITE_BASE_URL),
	]);
	const mediaOrigins = uniqueOrigins([
		parseHttpOrigin(env.MEDIA_PUBLIC_BASE_URL),
	]);
	const preconnectOrigins = uniqueOrigins([
		...mapOrigins.map((origin) => origin),
		...mediaOrigins.map((origin) => origin),
		"https://protomaps.github.io",
	]);
	return { mapOrigins, mediaOrigins, preconnectOrigins };
}

export interface RuntimeCachingMatchContext {
	sameOrigin: boolean;
	url: URL;
	request: Pick<Request, "headers">;
}

export function isRealtimeForcedNetworkRequest({
	sameOrigin,
	url,
	request,
}: RuntimeCachingMatchContext): boolean {
	return (
		sameOrigin &&
		url.pathname.startsWith("/api/") &&
		!url.pathname.startsWith("/api/realtime/") &&
		request.headers.get(REALTIME_FORCE_NETWORK_HEADER) ===
			REALTIME_FORCE_NETWORK_HEADER_VALUE
	);
}

/**
 * The SPA fallback returns index.html with status 200 for missing hashed
 * assets. Never persist that HTML as a JS/CSS chunk, or the dynamic import
 * keeps failing from the cache until the browser evicts it.
 */
export function isCacheableAssetResponse(
	response: Pick<Response, "headers" | "status">,
): boolean {
	if (response.status !== 200) {
		return false;
	}
	const contentType = response.headers.get("content-type") ?? "";
	return /(?:javascript|ecmascript|text\/css)/i.test(contentType);
}
