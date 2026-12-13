import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [
		react(),
		tailwindcss(),
		Icons({ compiler: "jsx", jsx: "react" }),
		cloudflare({
			configPath: process.env.WRANGLER_CONFIG_PATH ?? "./wrangler.jsonc",
			viteEnvironment: { name: "worker" },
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
