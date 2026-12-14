import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		projects: [
			{
				extends: false,
				plugins: [
					cloudflareTest(async () => {
						const migrations = await readD1Migrations({
							projectPath: import.meta.dirname,
							migrationsDir: "drizzle",
							migrationsPattern: "drizzle/*/migration.sql",
						});

						return {
							wrangler: { configPath: "./wrangler.jsonc" },
							miniflare: {
								bindings: { TEST_MIGRATIONS: migrations },
							},
						};
					}),
				],
				test: {
					name: "e2e-worker",
					include: ["e2e/worker/**/*.e2e.test.ts"],
				},
			},
			{
				extends: false,
				plugins: [react(), Icons({ compiler: "jsx", jsx: "react" })],
				resolve: {
					alias: {
						"@": fileURLToPath(new URL("./src/react-app", import.meta.url)),
					},
				},
				test: {
					name: "e2e-react",
					environment: "jsdom",
					env: {
						VITE_MAP_PMTILES_URL: "https://test.local/clorinda.pmtiles",
					},
					include: ["e2e/react/**/*.e2e.test.tsx"],
				},
			},
		],
	},
});
