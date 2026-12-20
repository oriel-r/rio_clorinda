import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
	STAGING,
	buildStagingVariables,
	buildStagingWranglerConfig,
	deriveStagingUrl,
	findD1DatabaseByName,
	outputContainsName,
	parseD1DatabaseList,
	parseR2BucketNames,
	parseWhoamiAccounts,
	parseWorkersSubdomain,
	planStagingSecrets,
	resolveAccountId,
} from "./provision-staging.ts";

const VALID_UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("Cloudflare CLI output parsing", () => {
	it("parses whoami accounts and resolves a single account or explicit override", () => {
		const accounts = parseWhoamiAccounts(
			`Wrangler banner noise\n${JSON.stringify({
				loggedIn: true,
				accounts: [
					{ id: "acc-1", name: "Personal" },
					{ id: "acc-2", name: "Work" },
					{ id: "" },
				],
			})}`,
		);
		expect(accounts).toEqual([
			{ id: "acc-1", name: "Personal" },
			{ id: "acc-2", name: "Work" },
		]);
		expect(resolveAccountId(" acc-explicit ", accounts)).toBe("acc-explicit");
		expect(() => resolveAccountId(undefined, accounts)).toThrowError(
			/Multiple Cloudflare accounts/,
		);
		expect(resolveAccountId(undefined, [accounts[0]!])).toBe("acc-1");
		expect(resolveAccountId(undefined, [])).toBeUndefined();
	});

	it("parses D1 database list and finds databases by name", () => {
		const raw = JSON.stringify([
			{ uuid: VALID_UUID, name: "rio-clorinda-db-staging" },
			{ uuid: "bad", name: "" },
		]);
		expect(parseD1DatabaseList(raw)).toEqual([
			{ uuid: VALID_UUID, name: "rio-clorinda-db-staging" },
		]);
		expect(findD1DatabaseByName(raw, "rio-clorinda-db-staging")).toEqual({
			uuid: VALID_UUID,
			name: "rio-clorinda-db-staging",
		});
		expect(findD1DatabaseByName(raw, "missing")).toBeNull();
	});

	it("parses R2 bucket list and matches queue names without substring false positives", () => {
		const r2Output = `Listing buckets...

name:                clorinda-en-alerta-media-staging
creation_date:       2026-12-17T00:00:00.000Z

name:                clorinda-en-alerta-media
creation_date:       2026-12-13T00:00:00.000Z`;
		expect(parseR2BucketNames(r2Output)).toEqual([
			"clorinda-en-alerta-media-staging",
			"clorinda-en-alerta-media",
		]);

		const queuesOutput =
			"id | name | created_on\nq1 | rio-clorinda-image-moderation-staging | 2026-12-17";
		expect(
			outputContainsName(queuesOutput, "rio-clorinda-image-moderation-staging"),
		).toBe(true);
		expect(
			outputContainsName(
				queuesOutput,
				"rio-clorinda-image-moderation-staging-dlq",
			),
		).toBe(false);
	});

	it("parses and derives the workers.dev staging URL", () => {
		const raw = JSON.stringify({ result: { subdomain: "demo-account" } });
		expect(parseWorkersSubdomain(raw)).toBe("demo-account");
		expect(
			deriveStagingUrl("rio-clorinda-staging", "demo-account"),
		).toBe("https://rio-clorinda-staging.demo-account.workers.dev");
		expect(
			deriveStagingUrl("rio-clorinda-staging", " demo-account.workers.dev "),
		).toBe("https://rio-clorinda-staging.demo-account.workers.dev");
		expect(deriveStagingUrl("rio-clorinda-staging", null)).toBeNull();
		expect(deriveStagingUrl("rio-clorinda-staging", "bad/subdomain")).toBeNull();
	});
});

describe("buildStagingWranglerConfig", () => {
	it("builds an isolated staging config without routes or cron triggers", () => {
		const config = buildStagingWranglerConfig(
			readFileSync("wrangler.jsonc", "utf8"),
			VALID_UUID,
		);

		expect(config.name).toBe(STAGING.workerName);
		expect(config.d1_databases?.[0]).toMatchObject({
			binding: "DB",
			database_name: STAGING.databaseName,
			database_id: VALID_UUID,
		});
		expect(config.r2_buckets?.[0]).toMatchObject({
			binding: "MEDIA",
			bucket_name: STAGING.mediaBucketName,
		});
		expect(config.queues?.producers?.[0]?.queue).toBe(
			STAGING.moderationQueueName,
		);
		expect(config.queues?.consumers?.[0]).toEqual({
			queue: STAGING.moderationQueueName,
			max_batch_size: 5,
			max_batch_timeout: 5,
			max_retries: 5,
			max_concurrency: 2,
			dead_letter_queue: STAGING.moderationDlqName,
		});
		expect(config.queues?.producers?.[1]?.queue).toBe(
			STAGING.pushNotificationsQueueName,
		);
		expect(config.queues?.consumers?.[1]).toEqual({
			queue: STAGING.pushNotificationsQueueName,
			max_batch_size: 5,
			max_batch_timeout: 5,
			max_retries: 4,
			max_concurrency: 4,
			dead_letter_queue: STAGING.pushNotificationsDlqName,
		});
		expect(config.ratelimits).toEqual([
			{
				name: "ACTOR_WRITE_LIMITER",
				namespace_id: STAGING.actorRateLimitNamespaceId,
				simple: { limit: 20, period: 60 },
			},
			{
				name: "IP_WRITE_LIMITER",
				namespace_id: STAGING.ipRateLimitNamespaceId,
				simple: { limit: 60, period: 60 },
			},
		]);
		expect(config.routes).toBeUndefined();
		expect(config.triggers).toBeUndefined();
		expect(config.workers_dev).toBe(true);
	});
});

describe("planStagingSecrets", () => {
	it("sets required secrets on first run and generates a session secret", () => {
		const mutations = planStagingSecrets({
			existingSecretNames: new Set(),
			env: {
				CLOUDFLARE_API_TOKEN: " first-token ",
				CLOUDFLARE_ACCOUNT_ID: " account-1 ",
			},
			accountId: "account-1",
			databaseId: VALID_UUID,
			generateSessionSecret: () => "generated-session-secret-at-least-32-chars",
		});

		expect(mutations).toEqual([
			{ name: "CLOUDFLARE_API_TOKEN", value: "first-token" },
			{ name: "CLOUDFLARE_ACCOUNT_ID", value: "account-1" },
			{ name: "CLOUDFLARE_D1_DATABASE_ID", value: VALID_UUID },
			{
				name: "SESSION_SECRET",
				value: "generated-session-secret-at-least-32-chars",
			},
			{
				name: "TURNSTILE_SECRET_KEY",
				value: STAGING.turnstileSecretKey,
			},
		]);
	});

	it("does not rotate existing secrets on repeated runs", () => {
		const mutations = planStagingSecrets({
			existingSecretNames: new Set([
				"CLOUDFLARE_API_TOKEN",
				"CLOUDFLARE_ACCOUNT_ID",
				"CLOUDFLARE_D1_DATABASE_ID",
				"SESSION_SECRET",
				"TURNSTILE_SECRET_KEY",
			]),
			env: {},
			accountId: "account-1",
			databaseId: VALID_UUID,
			generateSessionSecret: () => {
				throw new Error("must not regenerate");
			},
		});

		expect(mutations).toEqual([
			{ name: "CLOUDFLARE_D1_DATABASE_ID", value: VALID_UUID },
		]);
	});

	it("requires Cloudflare token on first run and validates explicit overrides", () => {
		expect(() =>
			planStagingSecrets({
				existingSecretNames: new Set(),
				env: {},
				accountId: "account-1",
				databaseId: VALID_UUID,
			}),
		).toThrowError(/CLOUDFLARE_API_TOKEN/);

		expect(() =>
			planStagingSecrets({
				existingSecretNames: new Set(["CLOUDFLARE_API_TOKEN"]),
				env: { STAGING_SESSION_SECRET: "short" },
				accountId: "account-1",
				databaseId: VALID_UUID,
			}),
		).toThrowError(/at least 32/);

		expect(() =>
			planStagingSecrets({
				existingSecretNames: new Set([
					"CLOUDFLARE_API_TOKEN",
					"CLOUDFLARE_ACCOUNT_ID",
					"SESSION_SECRET",
					"TURNSTILE_SECRET_KEY",
				]),
				env: { STAGING_R2_ACCESS_KEY_ID: "only-access-key" },
				accountId: "account-1",
				databaseId: VALID_UUID,
			}),
		).toThrowError(/must be provided together/);

		expect(() =>
			planStagingSecrets({
				existingSecretNames: new Set([
					"CLOUDFLARE_API_TOKEN",
					"CLOUDFLARE_ACCOUNT_ID",
					"SESSION_SECRET",
					"TURNSTILE_SECRET_KEY",
				]),
				env: { STAGING_VAPID_PUBLIC_KEY: "only-pub" },
				accountId: "account-1",
				databaseId: VALID_UUID,
			}),
		).toThrowError(/must be provided together/);
	});

	it("applies explicit optional overrides without requiring them on later runs", () => {
		const mutations = planStagingSecrets({
			existingSecretNames: new Set([
				"CLOUDFLARE_API_TOKEN",
				"CLOUDFLARE_ACCOUNT_ID",
				"CLOUDFLARE_D1_DATABASE_ID",
				"SESSION_SECRET",
				"TURNSTILE_SECRET_KEY",
			]),
			env: {
				STAGING_SESSION_SECRET: "rotated-session-secret-at-least-32-chars",
				STAGING_TURNSTILE_SECRET_KEY: "custom-turnstile",
				STAGING_OPERATOR_TOKEN: "operator-token",
				STAGING_R2_ACCESS_KEY_ID: "r2-key",
				STAGING_R2_SECRET_ACCESS_KEY: "r2-secret",
				STAGING_GOOGLE_VISION_API_KEY: "vision-key",
				STAGING_VAPID_PUBLIC_KEY: "vapid-pub",
				STAGING_VAPID_PRIVATE_KEY: "vapid-priv",
				STAGING_VAPID_SUBJECT: "mailto:ops@example.com",
			},
			accountId: "account-1",
			databaseId: VALID_UUID,
		});

		expect(mutations).toEqual([
			{ name: "CLOUDFLARE_D1_DATABASE_ID", value: VALID_UUID },
			{
				name: "SESSION_SECRET",
				value: "rotated-session-secret-at-least-32-chars",
			},
			{ name: "TURNSTILE_SECRET_KEY", value: "custom-turnstile" },
			{ name: "OPERATOR_TOKEN", value: "operator-token" },
			{ name: "R2_ACCESS_KEY_ID", value: "r2-key" },
			{ name: "R2_SECRET_ACCESS_KEY", value: "r2-secret" },
			{ name: "GOOGLE_VISION_API_KEY", value: "vision-key" },
			{ name: "VAPID_PUBLIC_KEY", value: "vapid-pub" },
			{ name: "VAPID_PRIVATE_KEY", value: "vapid-priv" },
			{ name: "VAPID_SUBJECT", value: "mailto:ops@example.com" },
		]);
	});
});

describe("buildStagingVariables", () => {
	it("builds staging variables and optional map overrides", () => {
		const variables = buildStagingVariables({
			workersSubdomain: "demo-account",
			env: {
				STAGING_MAP_PMTILES_URL: " https://tiles.example.com/map.pmtiles ",
			},
		});

		expect(variables).toEqual({
			CLOUDFLARE_WORKER_NAME: STAGING.workerName,
			CLOUDFLARE_D1_DATABASE_NAME: STAGING.databaseName,
			MEDIA_BUCKET_NAME: STAGING.mediaBucketName,
			IMAGE_MODERATION_QUEUE_NAME: STAGING.moderationQueueName,
			IMAGE_MODERATION_DLQ_NAME: STAGING.moderationDlqName,
			PUSH_NOTIFICATIONS_QUEUE_NAME: STAGING.pushNotificationsQueueName,
			PUSH_NOTIFICATIONS_DLQ_NAME: STAGING.pushNotificationsDlqName,
			ACTOR_RATE_LIMIT_NAMESPACE_ID: STAGING.actorRateLimitNamespaceId,
			IP_RATE_LIMIT_NAMESPACE_ID: STAGING.ipRateLimitNamespaceId,
			VITE_TURNSTILE_SITE_KEY: STAGING.turnstileSiteKey,
			STAGING_URL:
				"https://rio-clorinda-staging.demo-account.workers.dev",
			VITE_MAP_PMTILES_URL: "https://tiles.example.com/map.pmtiles",
		});
	});
});
