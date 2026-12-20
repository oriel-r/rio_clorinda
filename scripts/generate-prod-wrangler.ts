import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const UUID_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface D1DatabaseConfig {
	binding?: string;
	database_name?: string;
	database_id?: string;
	[key: string]: unknown;
}

export interface R2BucketConfig {
	binding?: string;
	bucket_name?: string;
	[key: string]: unknown;
}

export interface QueueProducerConfig {
	binding?: string;
	queue?: string;
	[key: string]: unknown;
}

export interface QueueConsumerConfig {
	queue?: string;
	dead_letter_queue?: string;
	[key: string]: unknown;
}

export interface QueuesConfig {
	producers?: QueueProducerConfig[];
	consumers?: QueueConsumerConfig[];
	[key: string]: unknown;
}

export interface RateLimitConfig {
	name?: string;
	namespace_id?: string;
	[key: string]: unknown;
}

export interface WranglerConfig {
	name?: string;
	d1_databases?: D1DatabaseConfig[];
	r2_buckets?: R2BucketConfig[];
	queues?: QueuesConfig;
	ratelimits?: RateLimitConfig[];
	triggers?: Record<string, unknown>;
	routes?: unknown;
	workers_dev?: boolean;
	vars?: Record<string, unknown>;
	[key: string]: unknown;
}

export type DeployTarget = "production" | "staging";

export interface ProdWranglerEnv {
	databaseId: string | undefined;
	target?: DeployTarget | undefined;
	workerName?: string | undefined;
	databaseName?: string | undefined;
	mediaPublicBaseUrl?: string | undefined;
	customDomain?: string | undefined;
	mediaBucketName?: string | undefined;
	moderationQueueName?: string | undefined;
	moderationDlqName?: string | undefined;
	pushNotificationsQueueName?: string | undefined;
	pushNotificationsDlqName?: string | undefined;
	actorRateLimitNamespaceId?: string | undefined;
	ipRateLimitNamespaceId?: string | undefined;
}

export interface AuthEnv {
	apiToken: string | undefined;
	accountId: string | undefined;
}

export interface CliOptions {
	requireAuth: boolean;
	verifyBuilt: boolean;
	target: DeployTarget;
	input: string;
	output: string;
	built: string;
}

export function isValidUuid(value: string): boolean {
	return UUID_PATTERN.test(value.trim());
}

export function parseDeployTarget(value: string | undefined): DeployTarget {
	const normalized = value?.trim().toLowerCase();
	if (!normalized || normalized === "production") {
		return "production";
	}
	if (normalized === "staging") {
		return "staging";
	}
	throw new Error(
		`Invalid deploy target "${value}". Expected "production" or "staging".`,
	);
}

/** Ensures Cloudflare deployment credentials are present without echoing secret values. */
export function assertRequiredAuth(env: AuthEnv): void {
	const missing: string[] = [];
	if (!env.apiToken?.trim()) {
		missing.push("CLOUDFLARE_API_TOKEN");
	}
	if (!env.accountId?.trim()) {
		missing.push("CLOUDFLARE_ACCOUNT_ID");
	}
	if (missing.length > 0) {
		throw new Error(
			`Missing required Cloudflare credentials in environment: ${missing.join(", ")}.`,
		);
	}
}

function findPrimaryD1Binding(config: WranglerConfig): D1DatabaseConfig {
	if (!Array.isArray(config.d1_databases)) {
		throw new Error("Expected d1_databases array in Wrangler configuration.");
	}
	const entry = config.d1_databases.find((db) => db?.binding === "DB");
	if (!entry || typeof entry !== "object") {
		throw new Error(
			'Expected a d1_databases entry with binding "DB" in Wrangler configuration.',
		);
	}
	return entry;
}

const CUSTOM_DOMAIN_PATTERN =
	/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function normalizeCustomDomain(value: string | undefined): string | undefined {
	const trimmed = value?.trim();
	if (!trimmed) {
		return undefined;
	}
	if (!CUSTOM_DOMAIN_PATTERN.test(trimmed)) {
		throw new Error(
			"Invalid CLOUDFLARE_CUSTOM_DOMAIN format; expected a bare hostname such as example.com.",
		);
	}
	return trimmed.toLowerCase();
}

function findMediaBucket(config: WranglerConfig): R2BucketConfig {
	if (!Array.isArray(config.r2_buckets)) {
		throw new Error("Expected r2_buckets array in Wrangler configuration.");
	}
	const entry = config.r2_buckets.find((bucket) => bucket?.binding === "MEDIA");
	if (!entry || typeof entry !== "object") {
		throw new Error(
			'Expected an r2_buckets entry with binding "MEDIA" in Wrangler configuration.',
		);
	}
	return entry;
}

function findQueueEntries(
	config: WranglerConfig,
	bindingName: string,
	defaultQueueName: string,
	fallbackFirst = false,
): {
	producer: QueueProducerConfig;
	consumer: QueueConsumerConfig;
} {
	if (!config.queues || typeof config.queues !== "object") {
		throw new Error("Expected queues configuration in Wrangler configuration.");
	}
	const producers = Array.isArray(config.queues.producers)
		? config.queues.producers
		: [];
	const consumers = Array.isArray(config.queues.consumers)
		? config.queues.consumers
		: [];
	const producer =
		producers.find((entry) => entry?.binding === bindingName) ??
		(fallbackFirst ? producers[0] : undefined);
	const consumer =
		consumers.find((entry) => entry?.queue === defaultQueueName) ??
		(producer?.queue
			? consumers.find((entry) => entry?.queue === producer.queue)
			: undefined) ??
		(fallbackFirst ? consumers[0] : undefined);
	if (!producer || !consumer) {
		throw new Error(
			`Expected a ${bindingName} producer and consumer in Wrangler configuration.`,
		);
	}
	return { producer, consumer };
}

function findModerationQueueEntries(config: WranglerConfig): {
	producer: QueueProducerConfig;
	consumer: QueueConsumerConfig;
} {
	return findQueueEntries(
		config,
		"IMAGE_MODERATION_QUEUE",
		"rio-clorinda-image-moderation",
		true,
	);
}

function findPushNotificationsQueueEntries(config: WranglerConfig): {
	producer: QueueProducerConfig;
	consumer: QueueConsumerConfig;
} {
	return findQueueEntries(
		config,
		"PUSH_NOTIFICATIONS_QUEUE",
		"rio-clorinda-push-notifications",
	);
}

function findRateLimit(config: WranglerConfig, name: string): RateLimitConfig {
	if (!Array.isArray(config.ratelimits)) {
		throw new Error("Expected ratelimits array in Wrangler configuration.");
	}
	const entry = config.ratelimits.find((item) => item?.name === name);
	if (!entry) {
		throw new Error(
			`Expected a ratelimits entry named "${name}" in Wrangler configuration.`,
		);
	}
	return entry;
}

function normalizeNamespaceId(
	value: string | undefined,
	label: string,
): string | undefined {
	const trimmed = value?.trim();
	if (!trimmed) {
		return undefined;
	}
	if (!/^[1-9]\d*$/.test(trimmed)) {
		throw new Error(
			`Invalid ${label}; expected a positive integer string.`,
		);
	}
	return trimmed;
}

function validateDatabaseId(databaseId: string | undefined): string {
	const trimmed = databaseId?.trim() ?? "";
	if (!trimmed) {
		throw new Error(
			"Missing CLOUDFLARE_D1_DATABASE_ID secret in production environment.",
		);
	}
	if (!isValidUuid(trimmed)) {
		throw new Error(
			"Invalid CLOUDFLARE_D1_DATABASE_ID format; expected a valid UUID.",
		);
	}
	return trimmed;
}

/** Builds a production Wrangler config object from public wrangler.jsonc and env overrides. */
export function buildProdWranglerConfig(
	rawJsonc: string,
	env: ProdWranglerEnv,
): WranglerConfig {
	const databaseId = validateDatabaseId(env.databaseId);

	const parsed = ts.parseConfigFileTextToJson("wrangler.jsonc", rawJsonc);
	if (parsed.error || !parsed.config || typeof parsed.config !== "object" || Array.isArray(parsed.config)) {
		throw new Error("Failed to parse wrangler.jsonc.");
	}

	const config = parsed.config as WranglerConfig;
	const dbEntry = findPrimaryD1Binding(config);

	dbEntry.database_id = databaseId;

	const target = env.target ?? "production";
	if (target !== "production" && target !== "staging") {
		throw new Error(`Unsupported deploy target "${String(target)}".`);
	}

	const workerName = env.workerName?.trim();
	if (workerName) {
		config.name = workerName;
	}

	const databaseName = env.databaseName?.trim();
	if (databaseName) {
		dbEntry.database_name = databaseName;
	}

	if (target === "staging") {
		delete config.routes;
		delete config.triggers;
		config.workers_dev = true;
	} else {
		const customDomain = normalizeCustomDomain(env.customDomain);
		if (customDomain) {
			config.routes = [{ pattern: customDomain, custom_domain: true }];
		} else {
			delete config.routes;
		}
	}

	const vars: Record<string, unknown> =
		typeof config.vars === "object" && config.vars !== null && !Array.isArray(config.vars)
			? { ...config.vars }
			: {};

	const mediaPublicBaseUrl = env.mediaPublicBaseUrl?.trim().replace(/\/+$/, "");
	if (mediaPublicBaseUrl) {
		vars.MEDIA_PUBLIC_BASE_URL = mediaPublicBaseUrl;
	}

	const mediaBucketName = env.mediaBucketName?.trim();
	if (mediaBucketName) {
		findMediaBucket(config).bucket_name = mediaBucketName;
		vars.R2_BUCKET_NAME = mediaBucketName;
	}

	if (Object.keys(vars).length > 0) {
		config.vars = vars;
	}

	const moderationQueueName = env.moderationQueueName?.trim();
	const moderationDlqName = env.moderationDlqName?.trim();
	if (moderationQueueName || moderationDlqName) {
		const { producer, consumer } = findModerationQueueEntries(config);
		if (moderationQueueName) {
			producer.queue = moderationQueueName;
			consumer.queue = moderationQueueName;
		}
		if (moderationDlqName) {
			consumer.dead_letter_queue = moderationDlqName;
		}
	}

	const pushNotificationsQueueName = env.pushNotificationsQueueName?.trim();
	const pushNotificationsDlqName = env.pushNotificationsDlqName?.trim();
	if (pushNotificationsQueueName || pushNotificationsDlqName) {
		const { producer, consumer } = findPushNotificationsQueueEntries(config);
		if (pushNotificationsQueueName) {
			producer.queue = pushNotificationsQueueName;
			consumer.queue = pushNotificationsQueueName;
		}
		if (pushNotificationsDlqName) {
			consumer.dead_letter_queue = pushNotificationsDlqName;
		}
	}

	const actorNamespaceId = normalizeNamespaceId(
		env.actorRateLimitNamespaceId,
		"ACTOR_RATE_LIMIT_NAMESPACE_ID",
	);
	if (actorNamespaceId) {
		findRateLimit(config, "ACTOR_WRITE_LIMITER").namespace_id = actorNamespaceId;
	}

	const ipNamespaceId = normalizeNamespaceId(
		env.ipRateLimitNamespaceId,
		"IP_RATE_LIMIT_NAMESPACE_ID",
	);
	if (ipNamespaceId) {
		findRateLimit(config, "IP_WRITE_LIMITER").namespace_id = ipNamespaceId;
	}

	return config;
}

/** Verifies the Vite-generated dist/worker/wrangler.json carries the expected production D1 database_id. */
export function verifyBuiltWranglerConfig(
	rawBuiltJson: string,
	expectedDatabaseId: string | undefined,
): void {
	const expectedId = validateDatabaseId(expectedDatabaseId);

	let parsed: unknown;
	try {
		parsed = JSON.parse(rawBuiltJson);
	} catch {
		throw new Error("Failed to parse built Wrangler JSON configuration.");
	}

	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("Built Wrangler configuration must be a JSON object.");
	}

	const dbEntry = findPrimaryD1Binding(parsed as WranglerConfig);
	if (!dbEntry.database_id || dbEntry.database_id !== expectedId) {
		throw new Error(
			'Built Wrangler configuration is missing or mismatched for D1 binding "DB" database_id.',
		);
	}
}

function readFlagValue(argv: string[], index: number, flag: string): string {
	const value = argv[index + 1];
	if (!value || value.startsWith("--")) {
		throw new Error(`Missing value for ${flag}.`);
	}
	return value;
}

export function parseCliArgs(
	argv: string[],
	defaultTarget: DeployTarget = "production",
): CliOptions {
	const options: CliOptions = {
		requireAuth: false,
		verifyBuilt: false,
		target: defaultTarget,
		input: "wrangler.jsonc",
		output: "wrangler.prod.jsonc",
		built: "dist/worker/wrangler.json",
	};

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--require-auth") {
			options.requireAuth = true;
		} else if (arg === "--verify-built") {
			options.verifyBuilt = true;
		} else if (arg === "--target") {
			options.target = parseDeployTarget(readFlagValue(argv, i, arg));
			i++;
		} else if (arg === "--input") {
			options.input = readFlagValue(argv, i, arg);
			i++;
		} else if (arg === "--output") {
			options.output = readFlagValue(argv, i, arg);
			i++;
		} else if (arg === "--built") {
			options.built = readFlagValue(argv, i, arg);
			i++;
		} else {
			throw new Error(`Unknown CLI argument: ${arg}`);
		}
	}

	return options;
}

export function runCli(
	argv: string[] = process.argv.slice(2),
	env: NodeJS.ProcessEnv = process.env,
): void {
	const options = parseCliArgs(argv, parseDeployTarget(env.DEPLOY_ENV));

	if (options.verifyBuilt) {
		const rawBuilt = readFileSync(options.built, "utf8");
		verifyBuiltWranglerConfig(rawBuilt, env.CLOUDFLARE_D1_DATABASE_ID);
		return;
	}

	if (options.requireAuth) {
		assertRequiredAuth({
			apiToken: env.CLOUDFLARE_API_TOKEN,
			accountId: env.CLOUDFLARE_ACCOUNT_ID,
		});
	}

	const rawJsonc = readFileSync(options.input, "utf8");
	const config = buildProdWranglerConfig(rawJsonc, {
		databaseId: env.CLOUDFLARE_D1_DATABASE_ID,
		target: options.target,
		workerName: env.CLOUDFLARE_WORKER_NAME,
		databaseName: env.CLOUDFLARE_D1_DATABASE_NAME,
		mediaPublicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
		customDomain: env.CLOUDFLARE_CUSTOM_DOMAIN,
		mediaBucketName: env.MEDIA_BUCKET_NAME,
		moderationQueueName: env.IMAGE_MODERATION_QUEUE_NAME,
		moderationDlqName: env.IMAGE_MODERATION_DLQ_NAME,
		pushNotificationsQueueName: env.PUSH_NOTIFICATIONS_QUEUE_NAME,
		pushNotificationsDlqName: env.PUSH_NOTIFICATIONS_DLQ_NAME,
		actorRateLimitNamespaceId: env.ACTOR_RATE_LIMIT_NAMESPACE_ID,
		ipRateLimitNamespaceId: env.IP_RATE_LIMIT_NAMESPACE_ID,
	});

	writeFileSync(options.output, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	runCli();
}
