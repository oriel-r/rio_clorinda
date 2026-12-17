import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import Icons from "unplugin-icons/vite";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { pwaManifest } from "./src/react-app/features/pwa/pwa.config";
import {
	isRealtimeForcedNetworkRequest,
	resolvePwaDeploymentOrigins,
} from "./src/react-app/features/pwa/pwa-runtime-caching";

export default defineConfig(({ mode }) => {
	const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
	const deploymentOrigins = resolvePwaDeploymentOrigins(env);
	const mapOrigins = new Set(deploymentOrigins.mapOrigins);
	const mediaOrigins = new Set(deploymentOrigins.mediaOrigins);
	const preconnectLinks = deploymentOrigins.preconnectOrigins
		.map(
			(origin) =>
				`<link rel="preconnect" href="${origin}" crossorigin />`,
		)
		.join("\n\t\t");

	return {
		plugins: [
			react(),
			tailwindcss(),
			Icons({ compiler: "jsx", jsx: "react" }),
			{
				name: "inject-deployment-preconnects",
				transformIndexHtml(html) {
					return html.replace(
						"<!-- vite:preconnect-origins -->",
						preconnectLinks,
					);
				},
			},
			cloudflare({
				configPath: process.env.WRANGLER_CONFIG_PATH ?? "./wrangler.jsonc",
				viteEnvironment: { name: "worker" },
			}),
			VitePWA({
				registerType: "prompt",
				includeAssets: ["favicon.svg", "icons/*.png"],
				manifest: pwaManifest,
				workbox: {
					maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
					cleanupOutdatedCaches: true,
					// The MapLibre worker (~150KB gzip) and the lazy map chunk
					// (~445KB gzip) are fetched on first map use and
					// runtime-cached below instead of blocking the SW install
					// (and competing with tiles) on a poor connection.
					globIgnores: [
						"**/maplibre-gl-worker-*.js",
						"**/MapExperience-*.js",
						"**/MapExperience-*.css",
					],
					navigateFallback: "/index.html",
					navigateFallbackDenylist: [/^\/api\//],
					runtimeCaching: [
						{
							// Realtime-triggered refreshes must reach the network rather than
							// being answered by NetworkFirst's timeout fallback cache.
							urlPattern: isRealtimeForcedNetworkRequest,
							handler: "NetworkOnly",
						},
						{
							urlPattern: ({ sameOrigin, url }) =>
								sameOrigin && url.pathname.includes("MapExperience-"),
							handler: "CacheFirst",
							options: {
								cacheName: "rio-clorinda-map-chunk",
								expiration: {
									maxEntries: 10,
									maxAgeSeconds: 60 * 60 * 24 * 365,
								},
								cacheableResponse: { statuses: [0, 200] },
							},
						},
						{
							urlPattern: ({ url }) =>
								url.pathname.includes("maplibre-gl-worker"),
							handler: "CacheFirst",
							options: {
								cacheName: "rio-clorinda-map-worker",
								expiration: {
									maxEntries: 4,
									maxAgeSeconds: 60 * 60 * 24 * 365,
								},
								cacheableResponse: { statuses: [0, 200] },
							},
						},
						{
							urlPattern: ({ url }) =>
								(url.hostname === "protomaps.github.io" &&
									url.pathname.startsWith("/basemaps-assets/")) ||
								(mapOrigins.has(url.origin) &&
									(url.pathname.startsWith("/fonts/") ||
										url.pathname.startsWith("/sprites/"))),
							handler: "CacheFirst",
							options: {
								cacheName: "rio-clorinda-map-assets",
								expiration: {
									maxEntries: 80,
									maxAgeSeconds: 60 * 60 * 24 * 30,
								},
								cacheableResponse: { statuses: [0, 200] },
							},
						},
						{
							urlPattern: ({ url }) => mediaOrigins.has(url.origin),
							handler: "CacheFirst",
							options: {
								cacheName: "rio-clorinda-marker-images",
								expiration: {
									maxEntries: 100,
									maxAgeSeconds: 60 * 60 * 24 * 30,
								},
								cacheableResponse: { statuses: [0, 200] },
							},
						},
						{
							urlPattern: ({ sameOrigin, url }) =>
								sameOrigin && url.pathname === "/api/hydrometry/snapshot",
							handler: "NetworkFirst",
							options: {
								cacheName: "rio-clorinda-hydrometry-snapshot",
								networkTimeoutSeconds: 2,
								expiration: {
									maxEntries: 2,
									maxAgeSeconds: 10 * 60,
								},
								cacheableResponse: { statuses: [200] },
							},
						},
						{
							urlPattern: ({ sameOrigin, url }) =>
								sameOrigin &&
								(url.pathname === "/api/markers" ||
									url.pathname === "/api/pumping-stations"),
							handler: "NetworkFirst",
							options: {
								cacheName: "rio-clorinda-api-read",
								networkTimeoutSeconds: 4,
								expiration: {
									maxEntries: 6,
									maxAgeSeconds: 60 * 60 * 24,
								},
								cacheableResponse: { statuses: [200] },
							},
						},
					],
				},
			}),
		],
		resolve: {
			alias: {
				"@": fileURLToPath(new URL("./src/react-app", import.meta.url)),
			},
		},
		environments: {
			worker: {
				build: {
					sourcemap: true,
				},
			},
		},
	};
});
