import { clientsClaim, type WorkboxPlugin } from "workbox-core";
import { ExpirationPlugin } from "workbox-expiration";
import {
	cleanupOutdatedCaches,
	precacheAndRoute,
	type PrecacheEntry,
} from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import {
	CacheFirst,
	NetworkFirst,
	NetworkOnly,
} from "workbox-strategies";
import {
	handleNotificationClickEvent,
	handlePushEvent,
	type MinimalClientsLike,
	type MinimalNotificationClickEvent,
	type MinimalPushEvent,
	type MinimalRegistrationLike,
} from "./features/notifications/sw-push";
import {
	isCacheableAssetResponse,
	isRealtimeForcedNetworkRequest,
} from "./features/pwa/pwa-runtime-caching";

declare global {
	interface Window {
		__WB_MANIFEST: Array<PrecacheEntry | string>;
		skipWaiting: () => Promise<void>;
	}
}

const SHELL_CACHE = "rio-clorinda-shell";
const ASSET_CACHE = "rio-clorinda-assets";
const MAP_ASSET_CACHE = "rio-clorinda-map-assets";
const MEDIA_CACHE = "rio-clorinda-marker-images";
const HYDROMETRY_CACHE = "rio-clorinda-hydrometry-snapshot";
const WEATHER_CACHE = "rio-clorinda-weather-snapshot";
const SENTINEL_CACHE = "rio-clorinda-sentinel-snapshot";
const SENTINEL_IMAGE_CACHE = "rio-clorinda-sentinel-images";
const API_READ_CACHE = "rio-clorinda-api-read";
const LEGACY_CACHES = [
	"rio-clorinda-map-chunk",
	"rio-clorinda-map-worker",
];

const mapOrigins = new Set(__PWA_MAP_ORIGINS__);
const mediaOrigins = new Set(__PWA_MEDIA_ORIGINS__);

const assetResponsePlugin: WorkboxPlugin = {
	cacheWillUpdate: async ({ response }) =>
		isCacheableAssetResponse(response) ? response : null,
};

cleanupOutdatedCaches();
clientsClaim();

self.addEventListener("message", (event) => {
	if ((event.data as { type?: string } | null)?.type === "SKIP_WAITING") {
		void self.skipWaiting();
	}
});

self.addEventListener("activate", (event) => {
	(
		event as Event & { waitUntil: (promise: Promise<unknown>) => void }
	).waitUntil(
		Promise.all(LEGACY_CACHES.map((cacheName) => caches.delete(cacheName))),
	);
});

self.addEventListener("push", (event) => {
	const registration = (
		self as unknown as { registration: MinimalRegistrationLike }
	).registration;
	handlePushEvent(event as unknown as MinimalPushEvent, registration);
});

self.addEventListener("notificationclick", (event) => {
	const clients = (self as unknown as { clients: MinimalClientsLike }).clients;
	handleNotificationClickEvent(
		event as unknown as MinimalNotificationClickEvent,
		clients,
		self.location.origin,
	);
});

registerRoute(
	({ request, url }) =>
		request.mode === "navigate" && !url.pathname.startsWith("/api/"),
	async ({ event, request }) => {
		let networkResponse: Response | null;
		try {
			networkResponse = await fetch(request, { cache: "no-cache" });
		} catch {
			networkResponse = null;
		}

		if (networkResponse?.ok) {
			const cache = await caches.open(SHELL_CACHE);
			event.waitUntil(
				cache.put("/index.html", networkResponse.clone()).catch(() => undefined),
			);
			return networkResponse;
		}

		const shellCache = await caches.open(SHELL_CACHE);
		return (
			(await shellCache.match("/index.html")) ??
			(await caches.match("/index.html")) ??
			networkResponse ??
			Response.error()
		);
	},
);

precacheAndRoute(self.__WB_MANIFEST);

registerRoute(
	({ sameOrigin, url }) =>
		sameOrigin && url.pathname.startsWith("/assets/"),
	new CacheFirst({
		cacheName: ASSET_CACHE,
		plugins: [
			assetResponsePlugin,
			new ExpirationPlugin({
				maxEntries: 40,
				maxAgeSeconds: 60 * 60 * 24 * 365,
			}),
		],
	}),
	"GET",
);

registerRoute(
	({ url }) =>
		(url.hostname === "protomaps.github.io" &&
			url.pathname.startsWith("/basemaps-assets/")) ||
		(mapOrigins.has(url.origin) &&
			(url.pathname.startsWith("/fonts/") ||
				url.pathname.startsWith("/sprites/"))),
	new CacheFirst({
		cacheName: MAP_ASSET_CACHE,
		plugins: [
			new ExpirationPlugin({
				maxEntries: 80,
				maxAgeSeconds: 60 * 60 * 24 * 30,
			}),
		],
	}),
	"GET",
);

registerRoute(
	({ url }) => mediaOrigins.has(url.origin),
	new CacheFirst({
		cacheName: MEDIA_CACHE,
		plugins: [
			new ExpirationPlugin({
				maxEntries: 100,
				maxAgeSeconds: 60 * 60 * 24 * 30,
			}),
		],
	}),
	"GET",
);

registerRoute(
	isRealtimeForcedNetworkRequest,
	new NetworkOnly(),
	"GET",
);

registerRoute(
	({ sameOrigin, url }) =>
		sameOrigin && url.pathname === "/api/hydrometry/snapshot",
	new NetworkFirst({
		cacheName: HYDROMETRY_CACHE,
		networkTimeoutSeconds: 2,
		plugins: [
			new ExpirationPlugin({
				maxEntries: 2,
				maxAgeSeconds: 10 * 60,
			}),
		],
	}),
	"GET",
);

registerRoute(
	({ sameOrigin, url }) =>
		sameOrigin && url.pathname === "/api/weather/snapshot",
	new NetworkFirst({
		cacheName: WEATHER_CACHE,
		networkTimeoutSeconds: 2,
		plugins: [
			new ExpirationPlugin({
				maxEntries: 2,
				maxAgeSeconds: 15 * 60,
			}),
		],
	}),
	"GET",
);

registerRoute(
	({ sameOrigin, url }) =>
		sameOrigin && url.pathname === "/api/sentinel/snapshot",
	new NetworkFirst({
		cacheName: SENTINEL_CACHE,
		networkTimeoutSeconds: 3,
		plugins: [
			new ExpirationPlugin({
				maxEntries: 2,
				maxAgeSeconds: 15 * 60,
			}),
		],
	}),
	"GET",
);

registerRoute(
	({ sameOrigin, url }) =>
		sameOrigin && /^\/api\/sentinel\/scans\/[^/]+\/image$/.test(url.pathname),
	new CacheFirst({
		cacheName: SENTINEL_IMAGE_CACHE,
		plugins: [
			{
				cacheWillUpdate: async ({ response }) => {
					if (response.status !== 200) {
						return null;
					}
					const cacheControl = response.headers.get("cache-control") ?? "";
					if (/no-store/i.test(cacheControl)) {
						return null;
					}
					const contentType = response.headers.get("content-type") ?? "";
					return /image\/png/i.test(contentType) ? response : null;
				},
			},
			new ExpirationPlugin({
				maxEntries: 24,
				maxAgeSeconds: 60 * 60 * 24 * 30,
			}),
		],
	}),
	"GET",
);

registerRoute(
	({ sameOrigin, url }) =>
		sameOrigin &&
		(url.pathname === "/api/markers" ||
			url.pathname === "/api/pumping-stations"),
	new NetworkFirst({
		cacheName: API_READ_CACHE,
		networkTimeoutSeconds: 4,
		plugins: [
			new ExpirationPlugin({
				maxEntries: 6,
				maxAgeSeconds: 60 * 60 * 24,
			}),
		],
	}),
	"GET",
);
