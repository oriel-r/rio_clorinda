import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { pwaManifest } from "./src/react-app/features/pwa/pwa.config";

export default defineConfig({
	plugins: [
		react(),
		tailwindcss(),
		Icons({ compiler: "jsx", jsx: "react" }),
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
				clientsClaim: true,
				navigateFallback: "/index.html",
				navigateFallbackDenylist: [/^\/api\//],
				runtimeCaching: [
					{
						urlPattern: ({ sameOrigin, url }) =>
							sameOrigin &&
							(url.pathname === "/api/hydrometry/snapshot" ||
								url.pathname === "/api/markers"),
						handler: "NetworkFirst",
						options: {
							cacheName: "rio-clorinda-api-read",
							networkTimeoutSeconds: 4,
							expiration: {
								maxEntries: 4,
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
});
