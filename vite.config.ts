import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import Icons from "unplugin-icons/vite";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { pwaManifest } from "./src/react-app/features/pwa/pwa.config.ts";
import { resolvePwaDeploymentOrigins } from "./src/react-app/features/pwa/pwa-runtime-caching.ts";

export default defineConfig(({ mode }) => {
	const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
	const deploymentOrigins = resolvePwaDeploymentOrigins(env);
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
				strategies: "injectManifest",
				srcDir: "src/react-app",
				filename: "sw.ts",
				registerType: "prompt",
				includeAssets: ["favicon.svg", "icons/*.png"],
				manifest: pwaManifest,
				injectManifest: {
					maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
					// The shell is precached for offline starts. Hashed map
					// assets stay out of the install payload and are cached on
					// first use by the service worker's asset route.
					globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}"],
					globIgnores: [
						"**/maplibre-gl-worker-*.js",
						"**/MapExperience-*.js",
						"**/MapExperience-*.css",
					],
				},
			}),
		],
		define: {
			__PWA_MAP_ORIGINS__: JSON.stringify(deploymentOrigins.mapOrigins),
			__PWA_MEDIA_ORIGINS__: JSON.stringify(deploymentOrigins.mediaOrigins),
		},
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
