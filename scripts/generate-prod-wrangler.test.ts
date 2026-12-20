import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	assertRequiredAuth,
	buildProdWranglerConfig,
	isValidUuid,
	parseCliArgs,
	parseDeployTarget,
	runCli,
	verifyBuiltWranglerConfig,
} from "./generate-prod-wrangler.ts";

const VALID_UUID = "123e4567-e89b-12d3-a456-426614174000";
const OTHER_UUID = "999e4567-e89b-12d3-a456-426614174999";

const SAMPLE_JSONC = `{
	// Public Wrangler config
	"name": "rio-clorinda",
	"main": "./src/worker/index.ts",
	"routes": [
		{
			"pattern": "stale.example.com",
			"custom_domain": true
		}
	],
	"d1_databases": [
		{
			"binding": "DB",
			"database_name": "rio-clorinda-db",
			"migrations_dir": "drizzle"
		}
	],
	"r2_buckets": [
		{
			"binding": "MEDIA",
			"bucket_name": "clorinda-en-alerta-media"
		}
	],
	"queues": {
		"producers": [
			{
				"binding": "IMAGE_MODERATION_QUEUE",
				"queue": "rio-clorinda-image-moderation"
			}
		],
		"consumers": [
			{
				"queue": "rio-clorinda-image-moderation",
				"dead_letter_queue": "rio-clorinda-image-moderation-dlq"
			}
		]
	},
	"ratelimits": [
		{
			"name": "ACTOR_WRITE_LIMITER",
			"namespace_id": "1001",
			"simple": { "limit": 20, "period": 60 }
		},
		{
			"name": "IP_WRITE_LIMITER",
			"namespace_id": "1002",
			"simple": { "limit": 60, "period": 60 }
		}
	],
	"triggers": {
		"crons": ["*/15 * * * *"]
	}
}`;

describe("isValidUuid", () => {
	it("accepts standard UUIDs with surrounding whitespace and rejects invalid values", () => {
		expect(isValidUuid(`  ${VALID_UUID}  `)).toBe(true);
		expect(isValidUuid("<YOUR_CLOUDFLARE_D1_DATABASE_ID>")).toBe(false);
		expect(isValidUuid("not-a-uuid")).toBe(false);
		expect(isValidUuid("")).toBe(false);
	});
});

describe("parseDeployTarget", () => {
	it("defaults to production and accepts staging", () => {
		expect(parseDeployTarget(undefined)).toBe("production");
		expect(parseDeployTarget("  ")).toBe("production");
		expect(parseDeployTarget("production")).toBe("production");
		expect(parseDeployTarget(" STAGING ")).toBe("staging");
	});

	it("rejects unknown targets", () => {
		expect(() => parseDeployTarget("preview")).toThrowError(
			/Invalid deploy target/,
		);
	});
});

describe("assertRequiredAuth", () => {
	it("passes when both credentials are present", () => {
		expect(() =>
			assertRequiredAuth({ apiToken: "tok", accountId: "acc" }),
		).not.toThrow();
	});

	it("throws naming missing credentials when absent or whitespace", () => {
		expect(() =>
			assertRequiredAuth({ apiToken: "  ", accountId: undefined }),
		).toThrowError(/CLOUDFLARE_API_TOKEN.*CLOUDFLARE_ACCOUNT_ID/);
		expect(() =>
			assertRequiredAuth({ apiToken: "tok", accountId: "" }),
		).toThrowError(/CLOUDFLARE_ACCOUNT_ID/);
	});
});

describe("buildProdWranglerConfig", () => {
	it("parses JSONC with comments and sets database_id and optional overrides", () => {
		const result = buildProdWranglerConfig(SAMPLE_JSONC, {
			databaseId: ` ${VALID_UUID} `,
			workerName: " custom-worker ",
			databaseName: " custom-db ",
		});

		expect(result.name).toBe("custom-worker");
		expect(result.d1_databases?.[0]).toMatchObject({
			binding: "DB",
			database_name: "custom-db",
			database_id: VALID_UUID,
		});
		expect(result.r2_buckets).toEqual([
			{ binding: "MEDIA", bucket_name: "clorinda-en-alerta-media" },
		]);
		expect(result.routes).toBeUndefined();
	});

	it("injects the public media base URL as a Worker var when configured", () => {
		const result = buildProdWranglerConfig(SAMPLE_JSONC, {
			databaseId: VALID_UUID,
			mediaPublicBaseUrl: " https://media.example.com/ ",
		});

		expect(result.vars).toEqual({
			MEDIA_PUBLIC_BASE_URL: "https://media.example.com",
		});
	});

	it("injects a custom domain route only when configured", () => {
		const result = buildProdWranglerConfig(SAMPLE_JSONC, {
			databaseId: VALID_UUID,
			customDomain: " App.Example.COM ",
		});

		expect(result.routes).toEqual([
			{ pattern: "app.example.com", custom_domain: true },
		]);

		const withoutDomain = buildProdWranglerConfig(SAMPLE_JSONC, {
			databaseId: VALID_UUID,
		});
		expect(withoutDomain.routes).toBeUndefined();
	});

	it("rejects invalid custom domains", () => {
		expect(() =>
			buildProdWranglerConfig(SAMPLE_JSONC, {
				databaseId: VALID_UUID,
				customDomain: "https://example.com/path",
			}),
		).toThrowError(/Invalid CLOUDFLARE_CUSTOM_DOMAIN/);
	});

	it("overrides media bucket, runtime bucket var, and moderation queue names", () => {
		const result = buildProdWranglerConfig(SAMPLE_JSONC, {
			databaseId: VALID_UUID,
			mediaPublicBaseUrl: "https://cdn.example.com/",
			mediaBucketName: " custom-media ",
			moderationQueueName: " custom-moderation ",
			moderationDlqName: " custom-moderation-dlq ",
		});

		expect(result.r2_buckets?.[0]).toEqual({
			binding: "MEDIA",
			bucket_name: "custom-media",
		});
		expect(result.vars).toEqual({
			MEDIA_PUBLIC_BASE_URL: "https://cdn.example.com",
			R2_BUCKET_NAME: "custom-media",
		});
		expect(result.queues).toEqual({
			producers: [
				{
					binding: "IMAGE_MODERATION_QUEUE",
					queue: "custom-moderation",
				},
			],
			consumers: [
				{
					queue: "custom-moderation",
					dead_letter_queue: "custom-moderation-dlq",
				},
			],
		});
	});

	it("builds staging config without routes or cron triggers and with isolated resources", () => {
		const result = buildProdWranglerConfig(SAMPLE_JSONC, {
			databaseId: VALID_UUID,
			target: "staging",
			workerName: "rio-clorinda-staging",
			databaseName: "rio-clorinda-db-staging",
			customDomain: "ignored.example.com",
			mediaBucketName: "clorinda-en-alerta-media-staging",
			moderationQueueName: "rio-clorinda-image-moderation-staging",
			moderationDlqName: "rio-clorinda-image-moderation-staging-dlq",
			actorRateLimitNamespaceId: "2001",
			ipRateLimitNamespaceId: "2002",
		});

		expect(result.name).toBe("rio-clorinda-staging");
		expect(result.d1_databases?.[0]).toMatchObject({
			binding: "DB",
			database_name: "rio-clorinda-db-staging",
			database_id: VALID_UUID,
		});
		expect(result.routes).toBeUndefined();
		expect(result.triggers).toBeUndefined();
		expect(result.workers_dev).toBe(true);
		expect(result.r2_buckets?.[0]).toEqual({
			binding: "MEDIA",
			bucket_name: "clorinda-en-alerta-media-staging",
		});
		expect(result.vars).toEqual({
			R2_BUCKET_NAME: "clorinda-en-alerta-media-staging",
		});
		expect(result.queues?.producers?.[0]?.queue).toBe(
			"rio-clorinda-image-moderation-staging",
		);
		expect(result.queues?.consumers?.[0]).toEqual({
			queue: "rio-clorinda-image-moderation-staging",
			dead_letter_queue: "rio-clorinda-image-moderation-staging-dlq",
		});
		expect(result.ratelimits).toEqual([
			{
				name: "ACTOR_WRITE_LIMITER",
				namespace_id: "2001",
				simple: { limit: 20, period: 60 },
			},
			{
				name: "IP_WRITE_LIMITER",
				namespace_id: "2002",
				simple: { limit: 60, period: 60 },
			},
		]);
	});

	it("preserves production cron triggers and rejects invalid rate limit ids", () => {
		const production = buildProdWranglerConfig(SAMPLE_JSONC, {
			databaseId: VALID_UUID,
		});

		expect(production.triggers).toEqual({ crons: ["*/15 * * * *"] });
		expect(production.workers_dev).toBeUndefined();

		expect(() =>
			buildProdWranglerConfig(SAMPLE_JSONC, {
				databaseId: VALID_UUID,
				actorRateLimitNamespaceId: "not-a-number",
			}),
		).toThrowError(/ACTOR_RATE_LIMIT_NAMESPACE_ID/);
	});

	it("overrides moderation and push notification queues independently", () => {
		const multiQueueJsonc = JSON.stringify({
			name: "rio-clorinda",
			d1_databases: [{ binding: "DB", database_name: "rio-clorinda-db" }],
			queues: {
				producers: [
					{
						binding: "IMAGE_MODERATION_QUEUE",
						queue: "rio-clorinda-image-moderation",
					},
					{
						binding: "PUSH_NOTIFICATIONS_QUEUE",
						queue: "rio-clorinda-push-notifications",
					},
				],
				consumers: [
					{
						queue: "rio-clorinda-image-moderation",
						dead_letter_queue: "rio-clorinda-image-moderation-dlq",
					},
					{
						queue: "rio-clorinda-push-notifications",
						dead_letter_queue: "rio-clorinda-push-notifications-dlq",
					},
				],
			},
		});

		const result = buildProdWranglerConfig(multiQueueJsonc, {
			databaseId: VALID_UUID,
			moderationQueueName: "custom-moderation",
			moderationDlqName: "custom-moderation-dlq",
			pushNotificationsQueueName: "custom-push",
			pushNotificationsDlqName: "custom-push-dlq",
		});

		expect(result.queues).toEqual({
			producers: [
				{
					binding: "IMAGE_MODERATION_QUEUE",
					queue: "custom-moderation",
				},
				{
					binding: "PUSH_NOTIFICATIONS_QUEUE",
					queue: "custom-push",
				},
			],
			consumers: [
				{
					queue: "custom-moderation",
					dead_letter_queue: "custom-moderation-dlq",
				},
				{
					queue: "custom-push",
					dead_letter_queue: "custom-push-dlq",
				},
			],
		});
	});

	it("rejects bucket or queue overrides when the bindings are missing", () => {
		const minimal = JSON.stringify({
			name: "app",
			d1_databases: [{ binding: "DB", database_name: "db" }],
		});

		expect(() =>
			buildProdWranglerConfig(minimal, {
				databaseId: VALID_UUID,
				mediaBucketName: "media",
			}),
		).toThrowError(/r2_buckets array/);

		expect(() =>
			buildProdWranglerConfig(minimal, {
				databaseId: VALID_UUID,
				moderationQueueName: "queue",
			}),
		).toThrowError(/queues configuration/);
	});

	it("targets the entry with binding DB even when it is not at index 0", () => {
		const multiDbJsonc = JSON.stringify({
			name: "rio-clorinda",
			d1_databases: [
				{ binding: "ANALYTICS_DB", database_name: "analytics" },
				{ binding: "DB", database_name: "rio-clorinda-db" },
			],
		});

		const result = buildProdWranglerConfig(multiDbJsonc, {
			databaseId: VALID_UUID,
			databaseName: "prod-db",
		});

		expect(result.d1_databases?.[0].database_id).toBeUndefined();
		expect(result.d1_databases?.[1]).toMatchObject({
			binding: "DB",
			database_name: "prod-db",
			database_id: VALID_UUID,
		});
	});

	it("rejects missing or invalid databaseId without echoing the value", () => {
		expect(() =>
			buildProdWranglerConfig(SAMPLE_JSONC, { databaseId: undefined }),
		).toThrowError(/Missing CLOUDFLARE_D1_DATABASE_ID/);

		const badValue = "<YOUR_CLOUDFLARE_D1_DATABASE_ID>";
		let caught: unknown;
		try {
			buildProdWranglerConfig(SAMPLE_JSONC, { databaseId: badValue });
		} catch (err) {
			caught = err;
		}
		expect(caught).toBeInstanceOf(Error);
		expect((caught as Error).message).toContain("Invalid CLOUDFLARE_D1_DATABASE_ID");
		expect((caught as Error).message).not.toContain(badValue);
	});

	it("rejects missing DB binding and invalid JSONC", () => {
		expect(() =>
			buildProdWranglerConfig(
				JSON.stringify({ name: "app", d1_databases: [{ binding: "OTHER" }] }),
				{ databaseId: VALID_UUID },
			),
		).toThrowError(/binding "DB"/);

		expect(() =>
			buildProdWranglerConfig("{ invalid jsonc", { databaseId: VALID_UUID }),
		).toThrowError(/Failed to parse wrangler\.jsonc/);
	});
});

describe("verifyBuiltWranglerConfig", () => {
	it("passes when built JSON contains matching database_id for binding DB", () => {
		const builtJson = JSON.stringify({
			d1_databases: [{ binding: "DB", database_id: VALID_UUID }],
		});

		expect(() => verifyBuiltWranglerConfig(builtJson, VALID_UUID)).not.toThrow();
	});

	it("throws without leaking UUID when database_id is missing or mismatched", () => {
		const missingIdJson = JSON.stringify({
			d1_databases: [{ binding: "DB" }],
		});
		expect(() =>
			verifyBuiltWranglerConfig(missingIdJson, VALID_UUID),
		).toThrowError(/missing or mismatched/);

		const mismatchedJson = JSON.stringify({
			d1_databases: [{ binding: "DB", database_id: OTHER_UUID }],
		});
		let caught: unknown;
		try {
			verifyBuiltWranglerConfig(mismatchedJson, VALID_UUID);
		} catch (err) {
			caught = err;
		}
		expect(caught).toBeInstanceOf(Error);
		expect((caught as Error).message).not.toContain(VALID_UUID);
		expect((caught as Error).message).not.toContain(OTHER_UUID);
	});
});

describe("parseCliArgs & runCli", () => {
	it("parses flags and defaults", () => {
		expect(parseCliArgs(["--require-auth", "--input", "a.jsonc", "--output", "b.jsonc"])).toEqual({
			requireAuth: true,
			verifyBuilt: false,
			target: "production",
			input: "a.jsonc",
			output: "b.jsonc",
			built: "dist/worker/wrangler.json",
		});
		expect(
			parseCliArgs(["--target", "staging", "--output", "wrangler.staging.jsonc"])
				.target,
		).toBe("staging");
		expect(parseCliArgs([], "staging").target).toBe("staging");
	});

	it("generates and verifies configs end-to-end in a temporary directory", () => {
		const dir = mkdtempSync(join(tmpdir(), "rio-clorinda-prod-cfg-"));
		try {
			const inputPath = join(dir, "wrangler.jsonc");
			const outputPath = join(dir, "wrangler.prod.jsonc");
			const builtPath = join(dir, "built.wrangler.json");

			writeFileSync(inputPath, SAMPLE_JSONC, "utf8");

			runCli(["--require-auth", "--input", inputPath, "--output", outputPath], {
				CLOUDFLARE_API_TOKEN: "test-token",
				CLOUDFLARE_ACCOUNT_ID: "test-account",
				CLOUDFLARE_D1_DATABASE_ID: VALID_UUID,
				CLOUDFLARE_WORKER_NAME: "rio-clorinda-prod",
				CLOUDFLARE_CUSTOM_DOMAIN: "clorinda.example.com",
				MEDIA_BUCKET_NAME: "prod-media",
				IMAGE_MODERATION_QUEUE_NAME: "prod-moderation",
				IMAGE_MODERATION_DLQ_NAME: "prod-moderation-dlq",
			});

			const generated = JSON.parse(readFileSync(outputPath, "utf8")) as {
				name: string;
				d1_databases: Array<{ binding: string; database_id: string }>;
				routes?: unknown;
				r2_buckets?: Array<{ binding: string; bucket_name: string }>;
				queues?: {
					producers?: Array<{ queue?: string }>;
					consumers?: Array<{
						queue?: string;
						dead_letter_queue?: string;
					}>;
				};
			};
			expect(generated.name).toBe("rio-clorinda-prod");
			expect(generated.d1_databases[0].database_id).toBe(VALID_UUID);
			expect(generated.routes).toEqual([
				{ pattern: "clorinda.example.com", custom_domain: true },
			]);
			expect(generated.r2_buckets?.[0]?.bucket_name).toBe("prod-media");
			expect(generated.queues?.producers?.[0]?.queue).toBe("prod-moderation");
			expect(generated.queues?.consumers?.[0]).toEqual({
				queue: "prod-moderation",
				dead_letter_queue: "prod-moderation-dlq",
			});

			writeFileSync(builtPath, JSON.stringify(generated), "utf8");
			expect(() =>
				runCli(["--verify-built", "--built", builtPath], {
					CLOUDFLARE_D1_DATABASE_ID: VALID_UUID,
				}),
			).not.toThrow();
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("generates a staging config without crons through DEPLOY_ENV and CLI overrides", () => {
		const dir = mkdtempSync(join(tmpdir(), "rio-clorinda-staging-cfg-"));
		try {
			const inputPath = join(dir, "wrangler.jsonc");
			const outputPath = join(dir, "wrangler.staging.jsonc");
			writeFileSync(inputPath, SAMPLE_JSONC, "utf8");

			runCli(
				["--input", inputPath, "--output", outputPath, "--target", "staging"],
				{
					CLOUDFLARE_D1_DATABASE_ID: VALID_UUID,
					CLOUDFLARE_WORKER_NAME: "rio-clorinda-staging",
					MEDIA_BUCKET_NAME: "staging-media",
					IMAGE_MODERATION_QUEUE_NAME: "staging-moderation",
					IMAGE_MODERATION_DLQ_NAME: "staging-moderation-dlq",
					ACTOR_RATE_LIMIT_NAMESPACE_ID: "2001",
					IP_RATE_LIMIT_NAMESPACE_ID: "2002",
				},
			);

			const generated = JSON.parse(readFileSync(outputPath, "utf8")) as {
				triggers?: unknown;
				routes?: unknown;
				workers_dev?: boolean;
				name?: string;
			};
			expect(generated.name).toBe("rio-clorinda-staging");
			expect(generated.triggers).toBeUndefined();
			expect(generated.routes).toBeUndefined();
			expect(generated.workers_dev).toBe(true);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
