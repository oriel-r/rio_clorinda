import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PWA_BYPASS_PATHS = [
	"/manifest.webmanifest",
	"/sw.js",
	"/workbox-*.js",
	"/index.html",
	"/favicon.svg",
	"/icons/*",
	"/assets/*",
] as const;

export const PWA_ACCESS_SESSION_DURATION = "720h";

export interface AccessApplicationSummary {
	id?: string;
	name?: string;
	domain?: string;
	path?: string | null;
	type?: string;
	session_duration?: string;
	[key: string]: unknown;
}

export interface AccessBypassApplication {
	name: string;
	domain: string;
	path: string;
	type: "self_hosted";
	session_duration: string;
	allowed_idps: string[];
	policies: Array<{
		name: string;
		decision: "bypass";
		include: Array<{ everyone: Record<string, never> }>;
	}>;
}

export interface AccessAuthEnv {
	apiToken: string | undefined;
	accountId: string | undefined;
}

type FetchFn = typeof fetch;

const API_BASE = "https://api.cloudflare.com/client/v4";

function normalizePath(path: string | null | undefined): string {
	if (!path) {
		return "";
	}
	return path.startsWith("/") ? path : `/${path}`;
}

export function assertRequiredAccessAuth(env: AccessAuthEnv): void {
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

export function buildBypassApplication(
	domain: string,
	path: string,
): AccessBypassApplication {
	return {
		name: `Río Clorinda PWA bypass ${path}`,
		domain,
		path,
		type: "self_hosted",
		session_duration: "24h",
		allowed_idps: [],
		policies: [
			{
				name: "Bypass PWA infrastructure",
				decision: "bypass",
				include: [{ everyone: {} }],
			},
		],
	};
}

export function selectAppsToCreate(
	existing: readonly AccessApplicationSummary[],
	domain: string,
	paths: readonly string[] = PWA_BYPASS_PATHS,
): string[] {
	const existingPaths = new Set(
		existing
			.filter((app) => app.domain === domain)
			.map((app) => normalizePath(app.path)),
	);
	return paths.filter((path) => !existingPaths.has(normalizePath(path)));
}

export function findRootAccessApplication(
	existing: readonly AccessApplicationSummary[],
	domain: string,
): AccessApplicationSummary | undefined {
	return existing.find(
		(app) => app.domain === domain && normalizePath(app.path) === "",
	);
}

interface CloudflareResponse<T> {
	success: boolean;
	result: T;
	errors?: Array<{ message?: string }>;
}

async function cloudflareRequest<T>(
	fetchFn: FetchFn,
	apiToken: string,
	path: string,
	init?: RequestInit,
): Promise<T> {
	const response = await fetchFn(`${API_BASE}${path}`, {
		...init,
		headers: {
			Authorization: `Bearer ${apiToken}`,
			"Content-Type": "application/json",
			...init?.headers,
		},
	});
	const parsed = (await response.json()) as CloudflareResponse<T>;
	if (!response.ok || !parsed.success) {
		const detail =
			parsed.errors?.map((error) => error.message).filter(Boolean).join("; ") ||
			`HTTP ${response.status}`;
		throw new Error(`Cloudflare API ${init?.method ?? "GET"} ${path} failed: ${detail}`);
	}
	return parsed.result;
}

export async function resolveAccessDomain(
	fetchFn: FetchFn,
	apiToken: string,
	accountId: string,
	env: NodeJS.ProcessEnv,
): Promise<string> {
	const override = env.ACCESS_APP_DOMAIN?.trim();
	if (override) {
		return override;
	}
	const subdomain = await cloudflareRequest<{ subdomain: string }>(
		fetchFn,
		apiToken,
		`/accounts/${accountId}/workers/subdomain`,
	);
	const workerName = env.CLOUDFLARE_WORKER_NAME?.trim() || "rio-clorinda";
	return `${workerName}.${subdomain.subdomain}.workers.dev`;
}

export async function configurePwaAccessBypass(
	env: NodeJS.ProcessEnv = process.env,
	fetchFn: FetchFn = fetch,
): Promise<{ domain: string; created: string[]; skipped: string[] }> {
	assertRequiredAccessAuth({
		apiToken: env.CLOUDFLARE_API_TOKEN,
		accountId: env.CLOUDFLARE_ACCOUNT_ID,
	});
	const apiToken = env.CLOUDFLARE_API_TOKEN as string;
	const accountId = env.CLOUDFLARE_ACCOUNT_ID as string;

	const domain = await resolveAccessDomain(fetchFn, apiToken, accountId, env);
	const existing = await cloudflareRequest<AccessApplicationSummary[]>(
		fetchFn,
		apiToken,
		`/accounts/${accountId}/access/apps?per_page=100`,
	);

	const toCreate = selectAppsToCreate(existing, domain);
	for (const path of toCreate) {
		await cloudflareRequest(
			fetchFn,
			apiToken,
			`/accounts/${accountId}/access/apps`,
			{
				method: "POST",
				body: JSON.stringify(buildBypassApplication(domain, path)),
			},
		);
		console.log(`Created Bypass Access application for ${domain}${path}`);
	}

	const rootApp = findRootAccessApplication(existing, domain);
	if (rootApp?.id && rootApp.session_duration !== PWA_ACCESS_SESSION_DURATION) {
		await cloudflareRequest(
			fetchFn,
			apiToken,
			`/accounts/${accountId}/access/apps/${rootApp.id}`,
			{
				method: "PUT",
				body: JSON.stringify({ session_duration: PWA_ACCESS_SESSION_DURATION }),
			},
		);
		console.log(
			`Extended Access session duration to ${PWA_ACCESS_SESSION_DURATION} for ${domain}`,
		);
	}

	return {
		domain,
		created: toCreate,
		skipped: PWA_BYPASS_PATHS.filter((path) => !toCreate.includes(path)),
	};
}

export function runCli(
	env: NodeJS.ProcessEnv = process.env,
	fetchFn: FetchFn = fetch,
): void {
	void configurePwaAccessBypass(env, fetchFn).catch((error: unknown) => {
		console.error(
			error instanceof Error ? error.message : "Access bypass configuration failed.",
		);
		process.exitCode = 1;
	});
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
	runCli();
}
