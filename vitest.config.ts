import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import react from "@vitejs/plugin-react";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "vitest/config";
import type { Reporter, SerializedError, TestModule } from "vitest/node";

const TEST_FILE_PATTERN = /\.(test|spec)\.[cm]?[jt]sx?$/i;

function isHiddenFrame(file: string): boolean {
	return TEST_FILE_PATTERN.test(file) || file.includes("node_modules");
}

function sanitizeMessage(message: string, firstLineOnly: boolean): string {
	const trimmed = message.trim();
	if (!trimmed) {
		return "Unknown error";
	}

	const lines = trimmed
		.split(/\r?\n/)
		.filter((line) => !/^\s*\d+\s*\|/.test(line) && !/^\s*\|\s*\^/.test(line));

	if (firstLineOnly) {
		return lines.find((line) => line.trim().length > 0) ?? trimmed.split(/\r?\n/)[0];
	}

	return lines.join("\n").trim() || trimmed.split(/\r?\n/)[0];
}

function formatErrorLines(
	error: SerializedError,
	root: string,
	firstLineOnly: boolean,
): string[] {
	const sanitized = sanitizeMessage(error.message ?? "", firstLineOnly);
	const header =
		error.name && !sanitized.startsWith(`${error.name}:`)
			? `  ${error.name}: ${sanitized}`
			: `  ${sanitized}`;

	const lines = [header];

	if (typeof error.diff === "string" && error.diff.trim().length > 0) {
		for (const diffLine of error.diff.trimEnd().split(/\r?\n/)) {
			lines.push(`  ${diffLine}`);
		}
	}

	for (const frame of error.stacks ?? []) {
		if (!isHiddenFrame(frame.file)) {
			lines.push(`  at ${relative(root, frame.file)}:${frame.line}:${frame.column}`);
		}
	}

	return lines;
}

function createBlackBoxReporter(): Reporter {
	let root = process.cwd();

	return {
		onInit(vitest) {
			root = vitest.config.root;
		},
		onTestRunEnd(
			testModules: ReadonlyArray<TestModule>,
			unhandledErrors: ReadonlyArray<SerializedError>,
		) {
			const blocks: string[] = [];
			let totalFiles = 0;
			let passedFiles = 0;
			let failedFiles = 0;
			let totalTests = 0;
			let passedTests = 0;
			let failedTests = 0;
			let skippedTests = 0;

			for (const testModule of testModules) {
				totalFiles++;
				if (testModule.ok()) {
					passedFiles++;
				} else {
					failedFiles++;
				}

				const projectPrefix = testModule.project.name
					? `[${testModule.project.name}] `
					: "";

				for (const err of testModule.errors()) {
					blocks.push(
						[
							`FAIL ${projectPrefix}${testModule.relativeModuleId}`,
							...formatErrorLines(err, root, true),
						].join("\n"),
					);
				}

				for (const suite of testModule.children.allSuites()) {
					for (const err of suite.errors()) {
						blocks.push(
							[
								`FAIL ${projectPrefix}${testModule.relativeModuleId} > ${suite.fullName}`,
								...formatErrorLines(err, root, false),
							].join("\n"),
						);
					}
				}

				for (const testCase of testModule.children.allTests()) {
					totalTests++;
					const result = testCase.result();

					if (result.state === "passed") {
						passedTests++;
					} else if (result.state === "skipped") {
						skippedTests++;
					} else if (result.state === "failed") {
						failedTests++;
						for (const err of result.errors) {
							blocks.push(
								[
									`FAIL ${projectPrefix}${testModule.relativeModuleId} > ${testCase.fullName}`,
									...formatErrorLines(err, root, false),
								].join("\n"),
							);
						}
					}
				}
			}

			for (const err of unhandledErrors) {
				blocks.push(["ERROR", ...formatErrorLines(err, root, true)].join("\n"));
			}

			if (blocks.length > 0) {
				process.stderr.write(`${blocks.join("\n\n")}\n\n`);
			}

			const skippedPart = skippedTests > 0 ? ` | ${skippedTests} skipped` : "";
			if (failedFiles === 0 && failedTests === 0 && unhandledErrors.length === 0) {
				process.stdout.write(
					`PASS  ${passedFiles} files | ${passedTests} tests${skippedPart}\n`,
				);
			} else {
				const skippedFailPart =
					skippedTests > 0 ? `, ${skippedTests} skipped` : "";
				process.stdout.write(
					`FAIL  ${failedFiles} failed, ${passedFiles} passed (${totalFiles} files) | ${failedTests} failed, ${passedTests} passed (${totalTests} tests)${skippedFailPart}\n`,
				);
			}
		},
	};
}

export default defineConfig({
	test: {
		silent: "passed-only",
		reporters: [createBlackBoxReporter()],
		onStackTrace(error, frame) {
			void error;
			if (isHiddenFrame(frame.file)) {
				return false;
			}
		},
		coverage: {
			provider: "istanbul",
			include: ["src/**/*.{ts,tsx}"],
			exclude: [
				"src/**/*.{test,spec}.{ts,tsx}",
				"src/react-app/test-setup.ts",
				"src/react-app/main.tsx",
				"src/worker/test-setup.ts",
			],
		},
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
								bindings: {
									TEST_MIGRATIONS: migrations,
									// Test-only secrets; production values are Worker secrets.
									SESSION_SECRET:
										"test-session-secret-do-not-use-in-production",
									TURNSTILE_SECRET_KEY: "test-turnstile-secret",
									OPERATOR_TOKEN: "test-operator-token",
								},
							},
						};
					}),
				],
				test: {
					name: "worker",
					include: ["src/worker/**/*.{test,spec}.ts"],
					setupFiles: ["./src/worker/test-setup.ts"],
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
					name: "react-app",
					environment: "jsdom",
					include: ["src/react-app/**/*.{test,spec}.{ts,tsx}"],
					setupFiles: ["./src/react-app/test-setup.ts"],
				},
			},
			{
				extends: false,
				test: {
					name: "shared",
					environment: "node",
					include: ["src/shared/**/*.{test,spec}.ts"],
				},
			},
			{
				extends: false,
				test: {
					name: "scripts",
					environment: "node",
					include: ["scripts/**/*.{test,spec}.ts"],
				},
			},
		],
	},
});
