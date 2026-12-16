import {
	REALTIME_FORCE_NETWORK_HEADER,
	REALTIME_FORCE_NETWORK_HEADER_VALUE,
} from "../../../shared/realtime";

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
