import { describe, expect, it } from "vitest";
import {
	REALTIME_FORCE_NETWORK_HEADER,
	REALTIME_FORCE_NETWORK_HEADER_VALUE,
} from "../../../shared/realtime";
import { isRealtimeForcedNetworkRequest } from "./pwa-runtime-caching";

function match(
	pathname: string,
	options: { sameOrigin?: boolean; headers?: Record<string, string> } = {},
) {
	return isRealtimeForcedNetworkRequest({
		sameOrigin: options.sameOrigin ?? true,
		url: new URL(`https://clorindaenalerta.com${pathname}`),
		request: { headers: new Headers(options.headers) },
	});
}

describe("realtime Workbox NetworkOnly rule", () => {
	it("matches same-origin API requests carrying the forced-network header", () => {
		expect(
			match("/api/markers", {
				headers: {
					[REALTIME_FORCE_NETWORK_HEADER]:
						REALTIME_FORCE_NETWORK_HEADER_VALUE,
				},
			}),
		).toBe(true);
	});

	it("does not intercept normal API reads or the websocket endpoint", () => {
		expect(match("/api/markers")).toBe(false);
		expect(match("/api/realtime/ws")).toBe(false);
		expect(
			match("/api/realtime/ws", {
				headers: {
					[REALTIME_FORCE_NETWORK_HEADER]:
						REALTIME_FORCE_NETWORK_HEADER_VALUE,
				},
			}),
		).toBe(false);
	});

	it("ignores cross-origin and non-API requests even with the header", () => {
		expect(
			match("/api/markers", {
				sameOrigin: false,
				headers: {
					[REALTIME_FORCE_NETWORK_HEADER]:
						REALTIME_FORCE_NETWORK_HEADER_VALUE,
				},
			}),
		).toBe(false);
		expect(
			match("/icons/icon-192.png", {
				headers: {
					[REALTIME_FORCE_NETWORK_HEADER]:
						REALTIME_FORCE_NETWORK_HEADER_VALUE,
				},
			}),
		).toBe(false);
	});
});
