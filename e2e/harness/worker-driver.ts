import {
	applyD1Migrations,
	createExecutionContext,
	createScheduledController,
	env,
	SELF,
	waitOnExecutionContext,
} from "cloudflare:test";
import { expect, vi } from "vitest";
import workerDefault from "../../src/worker/index";
import {
	type HydrometrySnapshotResponse,
	hydrometrySnapshotResponseSchema,
} from "./contracts";
import {
	buildDmhIndexConvencionalHtml,
	buildDmhVermasHtml,
	buildInaSeriesPayload,
	buildPnaAlturasHtml,
	INA_NOT_FOUND_BODY,
} from "./fixtures";

export interface D1MigrationEntry {
	name: string;
	queries: string[];
}

interface WorkerTestEnv {
	DB: D1Database;
	TEST_MIGRATIONS?: D1MigrationEntry[];
}

interface ScheduledWorkerEntrypoint {
	fetch?: (
		request: Request,
		env: unknown,
		ctx: ExecutionContext,
	) => Response | Promise<Response>;
	scheduled?: (
		controller: ScheduledController,
		env: unknown,
		ctx: ExecutionContext,
	) => void | Promise<void>;
}

export type MockFetchHandler =
	| Response
	| (() => Response | Promise<Response>)
	| { status: number; body: string | object; contentType?: string }
	| { throwError: Error };

export interface AgencyMockConfig {
	inaSeries?: Record<number, MockFetchHandler>;
	dmhVermas?: Record<string, MockFetchHandler>;
	dmhIndexConvencional?: MockFetchHandler;
	dmhIndexAutomatica?: MockFetchHandler;
	pnaAlturas?: MockFetchHandler;
	pnaHistorico?: MockFetchHandler;
	failAllExternal?: Error | { status: number; body: string };
}

function toResponse(handler: MockFetchHandler, defaultContentType: string): Response {
	if (handler instanceof Response) {
		return handler.clone();
	}
	if (typeof handler === "function") {
		throw new TypeError("Function handlers must be resolved asynchronously");
	}
	if ("throwError" in handler) {
		throw handler.throwError;
	}
	const bodyText =
		typeof handler.body === "string"
			? handler.body
			: JSON.stringify(handler.body);
	return new Response(bodyText, {
		status: handler.status,
		headers: {
			"content-type": handler.contentType ?? defaultContentType,
		},
	});
}

async function resolveHandler(
	handler: MockFetchHandler,
	defaultContentType: string,
): Promise<Response> {
	if (typeof handler === "function") {
		return handler();
	}
	return toResponse(handler, defaultContentType);
}

export interface AgencyFetchHarness {
	outboundUrls: string[];
	updateConfig: (next: AgencyMockConfig) => void;
	restore: () => void;
}

export function installAgencyFetchMock(
	initialConfig: AgencyMockConfig = {},
): AgencyFetchHarness {
	let config: AgencyMockConfig = { ...initialConfig };
	const outboundUrls: string[] = [];

	const mockedFetch = async (
		input: RequestInfo | URL,
		init?: RequestInit,
	): Promise<Response> => {
		void init;
		const urlStr =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.toString()
					: input.url;
		const url = new URL(urlStr);

		outboundUrls.push(urlStr);

		if (config.failAllExternal) {
			if (config.failAllExternal instanceof Error) {
				throw config.failAllExternal;
			}
			return new Response(config.failAllExternal.body, {
				status: config.failAllExternal.status,
				headers: { "content-type": "text/plain" },
			});
		}

		if (url.hostname === "alerta.ina.gob.ar") {
			const seriesMatch = url.pathname.match(/\/series\/(\d+)/);
			const querySeriesId = url.searchParams.get("series_id");
			const rawSeriesId = seriesMatch?.[1] ?? querySeriesId;
			if (!rawSeriesId) {
				throw new Error(`Unexpected INA URL without series_id: ${urlStr}`);
			}
			const seriesId = Number(rawSeriesId);
			const override = config.inaSeries?.[seriesId];
			if (override) {
				return resolveHandler(override, "application/json; charset=utf-8");
			}
			if ([6950, 55, 6951, 33396, 32025].includes(seriesId)) {
				return new Response(JSON.stringify(buildInaSeriesPayload(seriesId)), {
					status: 200,
					headers: { "content-type": "application/json; charset=utf-8" },
				});
			}
			return new Response(JSON.stringify(INA_NOT_FOUND_BODY), {
				status: 404,
				headers: { "content-type": "application/json; charset=utf-8" },
			});
		}

		if (
			url.hostname === "www.meteorologia.gov.py" ||
			url.hostname === "meteorologia.gov.py"
		) {
			if (url.pathname.includes("vermas_convencional.php")) {
				const code = url.searchParams.get("code") ?? "";
				const override = config.dmhVermas?.[code];
				if (override) {
					return resolveHandler(override, "text/html; charset=utf-8");
				}
				return new Response(buildDmhVermasHtml(code), {
					status: 200,
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			if (url.pathname.includes("indexconvencional.php")) {
				if (config.dmhIndexConvencional) {
					return resolveHandler(
						config.dmhIndexConvencional,
						"text/html; charset=utf-8",
					);
				}
				return new Response(buildDmhIndexConvencionalHtml(), {
					status: 200,
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			if (url.pathname.includes("indexautomatica.php")) {
				if (config.dmhIndexAutomatica) {
					return resolveHandler(
						config.dmhIndexAutomatica,
						"text/html; charset=utf-8",
					);
				}
				return new Response(buildDmhIndexConvencionalHtml(), {
					status: 200,
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			throw new Error(`Unexpected DMH URL: ${urlStr}`);
		}

		if (url.hostname === "contenidosweb.prefecturanaval.gob.ar") {
			if (url.searchParams.get("page") === "historico") {
				if (config.pnaHistorico) {
					return resolveHandler(
						config.pnaHistorico,
						"text/html; charset=utf-8",
					);
				}
				return new Response("<table><tbody></tbody></table>", {
					status: 200,
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			}
			if (config.pnaAlturas) {
				return resolveHandler(config.pnaAlturas, "text/html; charset=utf-8");
			}
			return new Response(buildPnaAlturasHtml("se"), {
				status: 200,
				headers: { "content-type": "text/html; charset=utf-8" },
			});
		}

		throw new Error(`Unexpected external fetch URL in E2E worker test: ${urlStr}`);
	};

	vi.stubGlobal("fetch", mockedFetch);

	return {
		outboundUrls,
		updateConfig(next: AgencyMockConfig) {
			config = { ...next };
		},
		restore() {
			vi.unstubAllGlobals();
		},
	};
}

export async function applyTestMigrations(): Promise<void> {
	const testEnv = env as unknown as WorkerTestEnv;
	const migrations = testEnv.TEST_MIGRATIONS ?? [];
	await applyD1Migrations(testEnv.DB, migrations);

	const { results } = await testEnv.DB.prepare(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'd1_migrations' AND name NOT LIKE '_cf_%'",
	).all<{ name: string }>();

	if (results && results.length > 0) {
		await testEnv.DB.batch(
			results.map((row) => testEnv.DB.prepare(`DELETE FROM "${row.name}"`)),
		);
	}
}

export async function runWorkerCron(cron = "* * * * *"): Promise<void> {
	const workerEntry = workerDefault as unknown as ScheduledWorkerEntrypoint;
	expect(
		typeof workerEntry.scheduled,
		"Worker default export must expose scheduled() for periodic hydrometry sync",
	).toBe("function");

	const controller = createScheduledController({ cron });
	const ctx = createExecutionContext();
	await workerEntry.scheduled!(controller, env, ctx);
	await waitOnExecutionContext(ctx);
}

export async function requestWorkerApi(
	path: string,
	init?: RequestInit,
): Promise<Response> {
	const normalizedPath = path.startsWith("/") ? path : `/${path}`;
	return SELF.fetch(new Request(`http://localhost${normalizedPath}`, init));
}

export async function fetchAndValidateSnapshot(
	query = "",
): Promise<{ response: Response; snapshot: HydrometrySnapshotResponse }> {
	const suffix = query
		? query.startsWith("?")
			? query
			: `?${query}`
		: "";
	const response = await requestWorkerApi(`/api/hydrometry/snapshot${suffix}`);
	expect(
		response.status,
		`Expected 200 OK from GET /api/hydrometry/snapshot${suffix}, got ${response.status}`,
	).toBe(200);
	const json = await response.json();
	const parsed = hydrometrySnapshotResponseSchema.safeParse(json);
	expect(
		parsed.success,
		parsed.success
			? undefined
			: `Snapshot schema mismatch: ${JSON.stringify(parsed.error.issues)}`,
	).toBe(true);
	if (!parsed.success) {
		throw new Error("Invalid hydrometry snapshot payload");
	}
	return { response, snapshot: parsed.data };
}
