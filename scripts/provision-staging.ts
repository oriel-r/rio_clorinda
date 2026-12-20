import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	buildProdWranglerConfig,
	isValidUuid,
	type WranglerConfig,
} from "./generate-prod-wrangler.ts";

export const STAGING = {
	branch: "development",
	environment: "staging",
	workerName: "rio-clorinda-staging",
	databaseName: "rio-clorinda-db-staging",
	mediaBucketName: "clorinda-en-alerta-media-staging",
	moderationQueueName: "rio-clorinda-image-moderation-staging",
	moderationDlqName: "rio-clorinda-image-moderation-staging-dlq",
	pushNotificationsQueueName: "rio-clorinda-push-notifications-staging",
	pushNotificationsDlqName: "rio-clorinda-push-notifications-staging-dlq",
	actorRateLimitNamespaceId: "2001",
	ipRateLimitNamespaceId: "2002",
	turnstileSiteKey: "1x00000000000000000000AA",
	turnstileSecretKey: "1x0000000000000000000000000000000AA",
	configFile: "wrangler.staging.jsonc",
} as const;

export interface CloudflareAccount {
	id: string;
	name?: string;
}

export interface D1DatabaseSummary {
	uuid: string;
	name: string;
}

export interface SecretMutation {
	name: string;
	value: string;
}

export interface StagingSecretPlanOptions {
	existingSecretNames: ReadonlySet<string>;
	env: NodeJS.ProcessEnv;
	accountId: string | undefined;
	databaseId: string;
	generateSessionSecret?: () => string;
}

const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

function stripAnsi(value: string): string {
	return value.replace(ANSI_ESCAPE, "");
}

function tryParseJson<T>(raw: string): T | null {
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

function parseJsonOutput<T>(raw: string, label: string): T {
	const cleaned = stripAnsi(raw).trim();
	const parsed = tryParseJson<T>(cleaned);
	if (parsed !== null) {
		return parsed;
	}
	const start = cleaned.search(/[[{]/);
	if (start >= 0) {
		const embedded = tryParseJson<T>(cleaned.slice(start));
		if (embedded !== null) {
			return embedded;
		}
	}
	throw new Error(`Failed to parse ${label} output as JSON.`);
}

export function parseWhoamiAccounts(raw: string): CloudflareAccount[] {
	const parsed = parseJsonOutput<{ accounts?: unknown }>(raw, "wrangler whoami");
	if (!Array.isArray(parsed.accounts)) {
		return [];
	}
	const accounts: CloudflareAccount[] = [];
	for (const entry of parsed.accounts) {
		if (!entry || typeof entry !== "object") {
			continue;
		}
		const record = entry as { id?: unknown; name?: unknown };
		if (typeof record.id !== "string" || !record.id.trim()) {
			continue;
		}
		accounts.push({
			id: record.id.trim(),
			...(typeof record.name === "string" ? { name: record.name } : {}),
		});
	}
	return accounts;
}

export function resolveAccountId(
	explicitAccountId: string | undefined,
	accounts: readonly CloudflareAccount[],
): string | undefined {
	const explicit = explicitAccountId?.trim();
	if (explicit) {
		return explicit;
	}
	if (accounts.length === 1) {
		return accounts[0]?.id;
	}
	if (accounts.length > 1) {
		throw new Error(
			"Multiple Cloudflare accounts found; set CLOUDFLARE_ACCOUNT_ID explicitly.",
		);
	}
	return undefined;
}

export function parseD1DatabaseList(raw: string): D1DatabaseSummary[] {
	const parsed = parseJsonOutput<unknown>(raw, "wrangler d1 list");
	if (!Array.isArray(parsed)) {
		throw new Error("Unexpected wrangler d1 list output.");
	}
	const databases: D1DatabaseSummary[] = [];
	for (const entry of parsed) {
		if (!entry || typeof entry !== "object") {
			continue;
		}
		const record = entry as { uuid?: unknown; name?: unknown };
		if (
			typeof record.uuid === "string" &&
			typeof record.name === "string" &&
			record.uuid.trim() &&
			record.name.trim()
		) {
			databases.push({
				uuid: record.uuid.trim(),
				name: record.name.trim(),
			});
		}
	}
	return databases;
}

export function findD1DatabaseByName(
	raw: string,
	name: string,
): D1DatabaseSummary | null {
	return parseD1DatabaseList(raw).find((entry) => entry.name === name) ?? null;
}

export function parseR2BucketNames(raw: string): string[] {
	const names = new Set<string>();
	for (const line of stripAnsi(raw).split(/\r?\n/)) {
		const match = line.match(/^\s*name:\s*(\S+)\s*$/);
		if (match?.[1]) {
			names.add(match[1]);
		}
	}
	return [...names];
}

export function outputContainsName(raw: string, name: string): boolean {
	const tokens = stripAnsi(raw).split(/[^a-zA-Z0-9-]+/);
	return tokens.includes(name);
}

export function parseWorkersSubdomain(raw: string): string | null {
	const parsed = tryParseJson<{
		result?: { subdomain?: unknown };
		subdomain?: unknown;
	}>(stripAnsi(raw).trim());
	const candidate =
		typeof parsed?.result?.subdomain === "string"
			? parsed.result.subdomain
			: typeof parsed?.subdomain === "string"
				? parsed.subdomain
				: null;
	const trimmed = candidate?.trim().replace(/\.workers\.dev\.?$/i, "");
	return trimmed && trimmed.length > 0 ? trimmed : null;
}

export function deriveStagingUrl(
	workerName: string,
	subdomain: string | null | undefined,
): string | null {
	const normalized = subdomain
		?.trim()
		.replace(/\.workers\.dev\.?$/i, "")
		.replace(/^https?:\/\//i, "")
		.replace(/\/+$/, "");
	if (
		!normalized ||
		!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(normalized)
	) {
		return null;
	}
	return `https://${workerName.trim()}.${normalized}.workers.dev`;
}

export function buildStagingWranglerConfig(
	rawJsonc: string,
	databaseId: string,
): WranglerConfig {
	return buildProdWranglerConfig(rawJsonc, {
		databaseId,
		target: "staging",
		workerName: STAGING.workerName,
		databaseName: STAGING.databaseName,
		mediaBucketName: STAGING.mediaBucketName,
		moderationQueueName: STAGING.moderationQueueName,
		moderationDlqName: STAGING.moderationDlqName,
		pushNotificationsQueueName: STAGING.pushNotificationsQueueName,
		pushNotificationsDlqName: STAGING.pushNotificationsDlqName,
		actorRateLimitNamespaceId: STAGING.actorRateLimitNamespaceId,
		ipRateLimitNamespaceId: STAGING.ipRateLimitNamespaceId,
	});
}

export function generateSessionSecret(): string {
	return randomBytes(48).toString("base64url");
}

export function planStagingSecrets(
	options: StagingSecretPlanOptions,
): SecretMutation[] {
	const {
		existingSecretNames,
		env,
		accountId,
		databaseId,
		generateSessionSecret: generate = generateSessionSecret,
	} = options;
	const hasExisting = (name: string) => existingSecretNames.has(name);
	const readEnv = (name: string) => env[name]?.trim() || undefined;
	const mutations: SecretMutation[] = [];

	const apiToken = readEnv("CLOUDFLARE_API_TOKEN");
	if (apiToken) {
		mutations.push({ name: "CLOUDFLARE_API_TOKEN", value: apiToken });
	} else if (!hasExisting("CLOUDFLARE_API_TOKEN")) {
		throw new Error(
			"Missing CLOUDFLARE_API_TOKEN in the environment. Provide it on the first run so staging can deploy, or add the staging environment secret manually.",
		);
	}

	const explicitAccountId = readEnv("CLOUDFLARE_ACCOUNT_ID");
	if (explicitAccountId) {
		mutations.push({
			name: "CLOUDFLARE_ACCOUNT_ID",
			value: explicitAccountId,
		});
	} else if (!hasExisting("CLOUDFLARE_ACCOUNT_ID")) {
		const derivedAccountId = accountId?.trim();
		if (!derivedAccountId) {
			throw new Error(
				"Missing CLOUDFLARE_ACCOUNT_ID. Set it explicitly or authenticate Wrangler with a single account.",
			);
		}
		mutations.push({
			name: "CLOUDFLARE_ACCOUNT_ID",
			value: derivedAccountId,
		});
	}

	if (!isValidUuid(databaseId)) {
		throw new Error("Invalid D1 database id for staging.");
	}
	mutations.push({
		name: "CLOUDFLARE_D1_DATABASE_ID",
		value: databaseId,
	});

	const sessionSecretOverride = readEnv("STAGING_SESSION_SECRET");
	if (sessionSecretOverride) {
		if (sessionSecretOverride.length < 32) {
			throw new Error("STAGING_SESSION_SECRET must be at least 32 characters long.");
		}
		mutations.push({
			name: "SESSION_SECRET",
			value: sessionSecretOverride,
		});
	} else if (!hasExisting("SESSION_SECRET")) {
		mutations.push({ name: "SESSION_SECRET", value: generate() });
	}

	const turnstileOverride = readEnv("STAGING_TURNSTILE_SECRET_KEY");
	if (turnstileOverride) {
		mutations.push({
			name: "TURNSTILE_SECRET_KEY",
			value: turnstileOverride,
		});
	} else if (!hasExisting("TURNSTILE_SECRET_KEY")) {
		mutations.push({
			name: "TURNSTILE_SECRET_KEY",
			value: STAGING.turnstileSecretKey,
		});
	}

	const operatorToken = readEnv("STAGING_OPERATOR_TOKEN");
	if (operatorToken) {
		mutations.push({ name: "OPERATOR_TOKEN", value: operatorToken });
	}

	const r2AccessKeyId = readEnv("STAGING_R2_ACCESS_KEY_ID");
	const r2SecretAccessKey = readEnv("STAGING_R2_SECRET_ACCESS_KEY");
	if (r2AccessKeyId || r2SecretAccessKey) {
		if (!r2AccessKeyId || !r2SecretAccessKey) {
			throw new Error(
				"STAGING_R2_ACCESS_KEY_ID and STAGING_R2_SECRET_ACCESS_KEY must be provided together.",
			);
		}
		mutations.push(
			{ name: "R2_ACCESS_KEY_ID", value: r2AccessKeyId },
			{ name: "R2_SECRET_ACCESS_KEY", value: r2SecretAccessKey },
		);
	}

	const visionApiKey = readEnv("STAGING_GOOGLE_VISION_API_KEY");
	if (visionApiKey) {
		mutations.push({ name: "GOOGLE_VISION_API_KEY", value: visionApiKey });
	}

	const vapidPublicKey = readEnv("STAGING_VAPID_PUBLIC_KEY");
	const vapidPrivateKey = readEnv("STAGING_VAPID_PRIVATE_KEY");
	const vapidSubject = readEnv("STAGING_VAPID_SUBJECT");
	if (vapidPublicKey || vapidPrivateKey || vapidSubject) {
		if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
			throw new Error(
				"STAGING_VAPID_PUBLIC_KEY, STAGING_VAPID_PRIVATE_KEY, and STAGING_VAPID_SUBJECT must be provided together.",
			);
		}
		mutations.push(
			{ name: "VAPID_PUBLIC_KEY", value: vapidPublicKey },
			{ name: "VAPID_PRIVATE_KEY", value: vapidPrivateKey },
			{ name: "VAPID_SUBJECT", value: vapidSubject },
		);
	}

	return mutations;
}

export function buildStagingVariables(options: {
	workersSubdomain: string | null | undefined;
	env: NodeJS.ProcessEnv;
}): Record<string, string> {
	const variables: Record<string, string> = {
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
	};
	const stagingUrl = deriveStagingUrl(STAGING.workerName, options.workersSubdomain);
	if (stagingUrl) {
		variables.STAGING_URL = stagingUrl;
	}
	const optionalVars: Array<[string, string]> = [
		["STAGING_MAP_PMTILES_URL", "VITE_MAP_PMTILES_URL"],
		["STAGING_MAP_GLYPHS_URL", "VITE_MAP_GLYPHS_URL"],
		["STAGING_MAP_SPRITE_BASE_URL", "VITE_MAP_SPRITE_BASE_URL"],
	];
	for (const [source, target] of optionalVars) {
		const value = options.env[source]?.trim();
		if (value) {
			variables[target] = value;
		}
	}
	return variables;
}

interface CommandOptions {
	env?: NodeJS.ProcessEnv;
	input?: string;
	label?: string;
}

interface CommandResult {
	status: number;
	stdout: string;
	stderr: string;
}

function runCommand(
	command: string,
	args: string[],
	options: CommandOptions = {},
): CommandResult {
	const result = spawnSync(command, args, {
		cwd: process.cwd(),
		env: options.env ?? process.env,
		encoding: "utf8",
		input: options.input ?? "",
		maxBuffer: 16 * 1024 * 1024,
	});
	if (result.error) {
		throw new Error(`Failed to run ${command}: ${result.error.message}`);
	}
	return {
		status: result.status ?? 1,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? "",
	};
}

function runOrThrow(
	command: string,
	args: string[],
	options: CommandOptions = {},
): CommandResult {
	const result = runCommand(command, args, options);
	if (result.status !== 0) {
		const details = stripAnsi(result.stderr || result.stdout).trim();
		const label = options.label ?? `${command} ${args[0] ?? ""}`.trim();
		throw new Error(
			`${label} failed (exit ${result.status})${details ? `: ${details}` : ""}`,
		);
	}
	return result;
}

function childEnv(overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	return {
		...process.env,
		NO_COLOR: "1",
		WRANGLER_HIDE_BANNER: "true",
		GH_PROMPT_DISABLED: "1",
		...overrides,
	};
}

function runWrangler(
	args: string[],
	env: NodeJS.ProcessEnv,
	label?: string,
): CommandResult {
	return runOrThrow("pnpm", ["exec", "wrangler", ...args], {
		env,
		label: label ?? `wrangler ${args.slice(0, 2).join(" ")}`,
	});
}

function ghApi(
	repo: string,
	method: "GET" | "PUT" | "POST",
	path: string,
	body: unknown,
	env: NodeJS.ProcessEnv,
): CommandResult {
	const args = [
		"api",
		"--method",
		method,
		`repos/${repo}/${path}`,
	];
	if (body !== undefined) {
		args.push("--input", "-");
	}
	return runOrThrow("gh", args, {
		env,
		input: body === undefined ? undefined : JSON.stringify(body),
		label: `gh api ${method} ${path}`,
	});
}

function ensureGitHubEnvironment(
	repo: string,
	env: NodeJS.ProcessEnv,
): void {
	ghApi(
		repo,
		"PUT",
		`environments/${STAGING.environment}`,
		{
			deployment_branch_policy: {
				protected_branches: false,
				custom_branch_policies: true,
			},
		},
		env,
	);

	const policiesRaw = ghApi(
		repo,
		"GET",
		`environments/${STAGING.environment}/deployment-branch-policies`,
		undefined,
		env,
	).stdout;
	const policies = parseJsonOutput<{
		branch_policies?: Array<{ name?: unknown; type?: unknown }>;
	}>(policiesRaw, "GitHub deployment branch policies");
	const hasDevelopmentPolicy = Array.isArray(policies.branch_policies)
		? policies.branch_policies.some(
				(policy) =>
					policy.name === STAGING.branch && policy.type === "branch",
			)
		: false;
	if (!hasDevelopmentPolicy) {
		ghApi(
			repo,
			"POST",
			`environments/${STAGING.environment}/deployment-branch-policies`,
			{ name: STAGING.branch, type: "branch" },
			env,
		);
	}
}

function listExistingSecretNames(
	repo: string,
	env: NodeJS.ProcessEnv,
): Set<string> {
	const raw = runOrThrow(
		"gh",
		[
			"secret",
			"list",
			"--env",
			STAGING.environment,
			"--repo",
			repo,
			"--json",
			"name",
		],
		{ env, label: "gh secret list" },
	).stdout;
	const parsed = parseJsonOutput<Array<{ name?: unknown }>>(
		raw,
		"gh secret list",
	);
	const names = new Set<string>();
	if (Array.isArray(parsed)) {
		for (const entry of parsed) {
			if (typeof entry.name === "string" && entry.name.trim()) {
				names.add(entry.name.trim());
			}
		}
	}
	return names;
}

async function fetchWorkersSubdomain(
	apiToken: string | undefined,
	accountId: string | undefined,
): Promise<string | null> {
	if (!apiToken || !accountId) {
		return null;
	}
	try {
		const response = await fetch(
			`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/workers/subdomain`,
			{
				headers: {
					Authorization: `Bearer ${apiToken}`,
				},
			},
		);
		if (!response.ok) {
			return null;
		}
		return parseWorkersSubdomain(await response.text());
	} catch {
		return null;
	}
}

async function main(): Promise<void> {
	const baseEnv = childEnv({});

	console.log("Verificando autenticación de GitHub CLI...");
	const ghAuth = runCommand("gh", ["auth", "status"], { env: baseEnv });
	if (ghAuth.status !== 0) {
		throw new Error(
			"GitHub CLI is not authenticated. Run `gh auth login` and try again.",
		);
	}
	const repo = stripAnsi(
		runOrThrow(
			"gh",
			["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"],
			{ env: baseEnv, label: "gh repo view" },
		).stdout,
	).trim();
	if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
		throw new Error("Could not determine the GitHub repository name.");
	}

	console.log("Verificando autenticación de Cloudflare...");
	const whoami = runOrThrow(
		"pnpm",
		["exec", "wrangler", "whoami", "--json"],
		{ env: baseEnv, label: "wrangler whoami" },
	);
	const accounts = parseWhoamiAccounts(whoami.stdout);
	const accountId = resolveAccountId(
		process.env.CLOUDFLARE_ACCOUNT_ID,
		accounts,
	);
	const wranglerEnv = childEnv({
		...(accountId ? { CLOUDFLARE_ACCOUNT_ID: accountId } : {}),
	});

	console.log(`Configurando Environment de GitHub \`${STAGING.environment}\`...`);
	ensureGitHubEnvironment(repo, baseEnv);
	const existingSecretNames = listExistingSecretNames(repo, baseEnv);

	if (
		!process.env.CLOUDFLARE_API_TOKEN?.trim() &&
		!existingSecretNames.has("CLOUDFLARE_API_TOKEN")
	) {
		throw new Error(
			"Missing CLOUDFLARE_API_TOKEN in the environment. Provide it on the first run so staging can deploy, or add the staging environment secret manually.",
		);
	}
	if (
		!process.env.CLOUDFLARE_ACCOUNT_ID?.trim() &&
		!accountId &&
		!existingSecretNames.has("CLOUDFLARE_ACCOUNT_ID")
	) {
		throw new Error(
			"Missing CLOUDFLARE_ACCOUNT_ID. Set it explicitly or authenticate Wrangler with a single account.",
		);
	}

	console.log("Asegurando recursos de D1...");
	let d1Databases = parseD1DatabaseList(
		runWrangler(["d1", "list", "--json"], wranglerEnv, "wrangler d1 list").stdout,
	);
	let stagingDatabase = d1Databases.find(
		(entry) => entry.name === STAGING.databaseName,
	);
	if (!stagingDatabase) {
		console.log(`Creando D1 ${STAGING.databaseName}...`);
		runWrangler(
			["d1", "create", STAGING.databaseName],
			wranglerEnv,
			"wrangler d1 create",
		);
		d1Databases = parseD1DatabaseList(
			runWrangler(
				["d1", "list", "--json"],
				wranglerEnv,
				"wrangler d1 list",
			).stdout,
		);
		stagingDatabase = d1Databases.find(
			(entry) => entry.name === STAGING.databaseName,
		);
	}
	if (!stagingDatabase) {
		throw new Error(`D1 database ${STAGING.databaseName} was not found after creation.`);
	}

	console.log("Asegurando bucket R2 de media...");
	const bucketList = runWrangler(
		["r2", "bucket", "list"],
		wranglerEnv,
		"wrangler r2 bucket list",
	);
	if (!parseR2BucketNames(bucketList.stdout).includes(STAGING.mediaBucketName)) {
		console.log(`Creando bucket R2 ${STAGING.mediaBucketName}...`);
		runWrangler(
			["r2", "bucket", "create", STAGING.mediaBucketName],
			wranglerEnv,
			"wrangler r2 bucket create",
		);
	}

	console.log("Asegurando colas de moderación...");
	let queueListOutput = runWrangler(
		["queues", "list"],
		wranglerEnv,
		"wrangler queues list",
	).stdout;
	for (const queueName of [
		STAGING.moderationDlqName,
		STAGING.moderationQueueName,
		STAGING.pushNotificationsDlqName,
		STAGING.pushNotificationsQueueName,
	]) {
		if (!outputContainsName(queueListOutput, queueName)) {
			console.log(`Creando cola ${queueName}...`);
			runWrangler(
				["queues", "create", queueName],
				wranglerEnv,
				"wrangler queues create",
			);
			queueListOutput = runWrangler(
				["queues", "list"],
				wranglerEnv,
				"wrangler queues list",
			).stdout;
			if (!outputContainsName(queueListOutput, queueName)) {
				throw new Error(`Queue ${queueName} was not found after creation.`);
			}
		}
	}

	console.log(`Generando ${STAGING.configFile}...`);
	const stagingConfig = buildStagingWranglerConfig(
		readFileSync("wrangler.jsonc", "utf8"),
		stagingDatabase.uuid,
	);
	writeFileSync(
		STAGING.configFile,
		`${JSON.stringify(stagingConfig, null, 2)}\n`,
		"utf8",
	);

	console.log("Aplicando migraciones D1 en staging...");
	runWrangler(
		[
			"d1",
			"migrations",
			"apply",
			"DB",
			"--remote",
			"--config",
			`./${STAGING.configFile}`,
			"-y",
		],
		wranglerEnv,
		"wrangler d1 migrations apply",
	);

	const secretMutations = planStagingSecrets({
		existingSecretNames,
		env: process.env,
		accountId,
		databaseId: stagingDatabase.uuid,
	});
	for (const secret of secretMutations) {
		runOrThrow(
			"gh",
			["secret", "set", secret.name, "--env", STAGING.environment],
			{
				env: baseEnv,
				input: secret.value,
				label: `gh secret set ${secret.name}`,
			},
		);
	}
	console.log(
		secretMutations.length > 0
			? `Secrets de staging actualizados: ${secretMutations.map((secret) => secret.name).join(", ")}`
			: "Secrets de staging ya configurados; no se rotaron.",
	);

	const workersSubdomain = await fetchWorkersSubdomain(
		process.env.CLOUDFLARE_API_TOKEN?.trim(),
		accountId,
	);
	const variables = buildStagingVariables({
		workersSubdomain,
		env: process.env,
	});
	for (const [name, value] of Object.entries(variables)) {
		runOrThrow(
			"gh",
			["variable", "set", name, "--env", STAGING.environment, "--body", value],
			{ env: baseEnv, label: `gh variable set ${name}` },
		);
	}
	runOrThrow(
		"gh",
		["variable", "set", "ENABLE_STAGING_DEPLOY", "--body", "true"],
		{ env: baseEnv, label: "gh variable set ENABLE_STAGING_DEPLOY" },
	);

	const stagingUrl = variables.STAGING_URL;
	console.log("Staging provisionado correctamente.");
	console.log(`- Worker: ${STAGING.workerName}`);
	console.log(`- D1: ${STAGING.databaseName}`);
	console.log(`- R2 media: ${STAGING.mediaBucketName}`);
	console.log(
		`- Colas: ${STAGING.moderationQueueName} (DLQ ${STAGING.moderationDlqName})`,
	);
	console.log(
		stagingUrl
			? `- URL: ${stagingUrl}`
			: "- URL: no se pudo derivar el subdominio workers.dev; definí STAGING_URL en el Environment staging o en las variables de Actions.",
	);
	console.log(
		`- Deploy: automático al mergear un PR a ${STAGING.branch}; sin crons.`,
	);
	console.log("Próximo paso: pnpm staging:seed");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	main().catch((error: unknown) => {
		const message = error instanceof Error ? error.message : String(error);
		console.error(message);
		process.exitCode = 1;
	});
}
