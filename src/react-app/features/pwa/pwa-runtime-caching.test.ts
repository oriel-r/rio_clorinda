import { describe, expect, it } from "vitest";
import {
	REALTIME_FORCE_NETWORK_HEADER,
	REALTIME_FORCE_NETWORK_HEADER_VALUE,
} from "../../../shared/realtime";
import {
	isCacheableAssetResponse,
	isRealtimeForcedNetworkRequest,
	resolvePwaDeploymentOrigins,
} from "./pwa-runtime-caching";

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

describe("resolvePwaDeploymentOrigins", () => {
	it("derives cache and preconnect origins from deployment env", () => {
		const origins = resolvePwaDeploymentOrigins({
			VITE_MAP_PMTILES_URL:
				"https://tiles.example.com/clorinda-20261213.pmtiles",
			VITE_MAP_GLYPHS_URL:
				"https://tiles.example.com/fonts/{fontstack}/{range}.pbf",
			VITE_MAP_SPRITE_BASE_URL: "https://sprites.example.com/sprites/v4",
			MEDIA_PUBLIC_BASE_URL: "https://media.example.com/",
		});

		expect(origins.mapOrigins).toEqual([
			"https://tiles.example.com",
			"https://sprites.example.com",
		]);
		expect(origins.mediaOrigins).toEqual(["https://media.example.com"]);
		expect(origins.preconnectOrigins).toEqual([
			"https://tiles.example.com",
			"https://sprites.example.com",
			"https://media.example.com",
			"https://protomaps.github.io",
		]);
	});

	it("ignores missing or invalid URLs and keeps the default Protomaps preconnect", () => {
		const origins = resolvePwaDeploymentOrigins({
			VITE_MAP_PMTILES_URL: "not-a-url",
			MEDIA_PUBLIC_BASE_URL: "ftp://media.example.com",
		});

		expect(origins).toEqual({
			mapOrigins: [],
			mediaOrigins: [],
			preconnectOrigins: ["https://protomaps.github.io"],
		});
	});
});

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

describe("isCacheableAssetResponse", () => {
	it.each([
		["text/javascript", true],
		["application/javascript; charset=utf-8", true],
		["text/css; charset=utf-8", true],
		["text/html; charset=utf-8", false],
		["application/json", false],
	])("accepts content-type %s -> %s", (contentType, expected) => {
		const response = new Response(
			contentType === "text/css; charset=utf-8" ? "body{}" : "export {}",
			{
				status: 200,
				headers: { "content-type": contentType },
			},
		);

		expect(isCacheableAssetResponse(response)).toBe(expected);
	});

	it("rejects non-200 responses even with a script content type", () => {
		const response = new Response("missing", {
			status: 404,
			headers: { "content-type": "text/javascript" },
		});

		expect(isCacheableAssetResponse(response)).toBe(false);
	});
});
