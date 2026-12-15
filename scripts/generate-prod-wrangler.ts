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

export interface WranglerConfig {
	name?: string;
	d1_databases?: D1DatabaseConfig[];
	[key: string]: unknown;
}

export interface ProdWranglerEnv {
	databaseId: string | undefined;
	workerName?: string | undefined;
	databaseName?: string | undefined;
	mediaPublicBaseUrl?: string | undefined;
}

export interface AuthEnv {
	apiToken: string | undefined;
	accountId: string | undefined;
}

export interface CliOptions {
	requireAuth: boolean;
	verifyBuilt: boolean;
	input: string;
	output: string;
	built: string;
}

export function isValidUuid(value: string): boolean {
	return UUID_PATTERN.test(value.trim());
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

	const workerName = env.workerName?.trim();
	if (workerName) {
		config.name = workerName;
	}

	const databaseName = env.databaseName?.trim();
	if (databaseName) {
		dbEntry.database_name = databaseName;
	}

	const mediaPublicBaseUrl = env.mediaPublicBaseUrl?.trim().replace(/\/+$/, "");
	if (mediaPublicBaseUrl) {
		config.vars = {
			...(typeof config.vars === "object" && config.vars !== null && !Array.isArray(config.vars)
				? config.vars
				: {}),
			MEDIA_PUBLIC_BASE_URL: mediaPublicBaseUrl,
		};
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

export function parseCliArgs(argv: string[]): CliOptions {
	const options: CliOptions = {
		requireAuth: false,
		verifyBuilt: false,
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
	const options = parseCliArgs(argv);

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
		workerName: env.CLOUDFLARE_WORKER_NAME,
		databaseName: env.CLOUDFLARE_D1_DATABASE_NAME,
		mediaPublicBaseUrl: env.MEDIA_PUBLIC_BASE_URL,
	});

	writeFileSync(options.output, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	runCli();
}
