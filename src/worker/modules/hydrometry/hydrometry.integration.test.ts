import {
	createExecutionContext,
	createScheduledController,
	SELF,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { asc, eq } from "drizzle-orm";
import { hc } from "hono/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	hydrometrySnapshotResponseSchema,
	STATION_CATALOG,
} from "../../../shared/hydrometry";
import worker, { type AppType } from "../../index";
import { createDb } from "../../platform/cloudflare/db";
import { createHydrometryModule } from "./hydrometry.module";
import {
	hydrometryStations,
	hydrometrySyncRuns,
	hydrometryTrendPoints,
} from "./hydrometry.schema";
import type { FetchFn } from "./sources/types";

const BASE_NOW = new Date(Date.now() - 60 * 60 * 1000);

interface MockUpstreamConfig {
	inaSeries?: Record<
		string,
		| {
				status?: number;
				unit?: "m" | "cm";
				observations?: Array<{ timestart: string; valor: number }>;
		  }
		| "error"
	>;
	dmhIndexStatus?: number;
	dmhIndexEntries?: Array<{
		code: string;
		name: string;
		dateStr: string;
		level: string;
		deltaCm?: number;
	}>;
	dmhStations?: Record<
		string,
		| {
				status?: number;
				name: string;
				categories: string[];
				data: Array<number | string>;
		  }
		| "error"
	>;
	pnaStatus?: number;
	pnaHtml?: string;
}

function formatDmhDateFromIsoDayOffset(baseDate: Date, dayOffset: number): string {
	const target = new Date(baseDate.getTime() + dayOffset * 86_400_000);
	const dd = String(target.getUTCDate()).padStart(2, "0");
	const mm = String(target.getUTCMonth() + 1).padStart(2, "0");
	const yyyy = target.getUTCFullYear();
	return `${dd}-${mm}-${yyyy}`;
}

function buildDefaultObservations(
	baseDate: Date,
	count: number,
	startLevel: number,
	stepMeters: number,
	stepHours = 6,
): Array<{ timestart: string; valor: number }> {
	const list: Array<{ timestart: string; valor: number }> = [];
	const totalHours = (count - 1) * stepHours;
	for (let i = 0; i < count; i += 1) {
		const hoursAgo = totalHours - i * stepHours;
		const ts = new Date(baseDate.getTime() - hoursAgo * 3_600_000).toISOString();
		list.push({
			timestart: ts,
			valor: Math.round((startLevel + i * stepMeters) * 1000) / 1000,
		});
	}
	return list;
}

function buildDefaultMockConfig(baseDate: Date): Required<MockUpstreamConfig> {
	const dmhDates = Array.from({ length: 8 }, (_, idx) =>
		formatDmhDateFromIsoDayOffset(baseDate, idx - 7),
	);

	return {
		inaSeries: {
			"6950": {
				unit: "m",
				observations: buildDefaultObservations(baseDate, 6, 4.9, 0.04, 12),
			},
			"55": {
				unit: "m",
				observations: buildDefaultObservations(baseDate, 6, 3.1, 0.04, 12),
			},
			"6951": {
				unit: "m",
				observations: buildDefaultObservations(baseDate, 6, 4.2, 0.02, 12),
			},
			"33396": {
				unit: "cm",
				observations: [
					{
						timestart: new Date(baseDate.getTime() - 24 * 3_600_000).toISOString(),
						valor: 195,
					},
					{
						timestart: new Date(baseDate.getTime() - 1 * 3_600_000).toISOString(),
						valor: 210,
					},
				],
			},
			// > 15 points to exercise chunked D1 trend-point upserts under the 100-variable limit
			"32025": {
				unit: "m",
				observations: buildDefaultObservations(baseDate, 24, 4.3, 0.05, 6),
			},
		},
		dmhIndexStatus: 200,
		dmhIndexEntries: [
			{
				code: "2000086218",
				name: "Asunción",
				dateStr: dmhDates[dmhDates.length - 1],
				level: "3.42",
				deltaCm: 12,
			},
			{
				code: "2000086219",
				name: "Itá Enramada",
				dateStr: dmhDates[dmhDates.length - 1],
				level: "3.15",
				deltaCm: 5,
			},
			{
				code: "2000086211",
				name: "Villeta",
				dateStr: dmhDates[dmhDates.length - 1],
				level: "3.85",
				deltaCm: -4,
			},
			{
				code: "2000086134",
				name: "Concepción",
				dateStr: dmhDates[dmhDates.length - 1],
				level: "4.60",
				deltaCm: 15,
			},
		],
		dmhStations: {
			"2000086218": {
				name: "Asunción",
				categories: dmhDates,
				data: [3.1, 3.15, 3.2, 3.22, 3.25, 3.28, 3.3, 3.42],
			},
			"2000086219": {
				name: "Itá Enramada",
				categories: dmhDates,
				data: [2.9, 2.95, 3.0, 3.02, 3.05, 3.08, 3.1, 3.15],
			},
			"2000086211": {
				name: "Villeta",
				categories: dmhDates,
				data: [3.95, 3.92, 3.9, 3.9, 3.89, 3.89, 3.89, 3.85],
			},
			"2000086134": {
				name: "Concepción",
				categories: dmhDates,
				data: [3.8, 3.9, 4.0, 4.1, 4.2, 4.35, 4.45, 4.6],
			},
		},
		pnaStatus: 503,
		pnaHtml: "",
	};
}

function renderDmhIndexHtml(
	entries: NonNullable<MockUpstreamConfig["dmhIndexEntries"]>,
): string {
	const rows = entries
		.map((entry) => {
			const deltaCell =
				entry.deltaCm !== undefined
					? entry.deltaCm >= 0
						? `<i class="fa fa-arrow-up"></i> ${entry.deltaCm} cm`
						: `<i class="fa fa-arrow-down"></i> ${Math.abs(entry.deltaCm)} cm`
					: "S/D";
			return `<tr>
				<td><a href="vermas_convencional.php?code=${entry.code}">${entry.name}</a></td>
				<td>${entry.dateStr}</td>
				<td>${entry.level}</td>
				<td>${deltaCell}</td>
			</tr>`;
		})
		.join("\n");
	return `<!doctype html><html><body><table><tbody>${rows}</tbody></table></body></html>`;
}

function renderDmhVermasHtml(station: {
	name: string;
	categories: string[];
	data: Array<number | string>;
}): string {
	const phpVars = {
		nombre: station.name,
		periodo: "7d",
		categories: station.categories,
		data: station.data,
	};
	return `<!doctype html><html><head><script>var php_vars = ${JSON.stringify(phpVars)};</script></head><body></body></html>`;
}

function resolveMockBodyAndStatus(
	url: string,
	config: Required<MockUpstreamConfig>,
): { status: number; body: string; contentType: string } {
	const parsed = new URL(url);

	if (parsed.hostname === "alerta.ina.gob.ar") {
		const match = /\/obs\/puntual\/series\/(\d+)$/.exec(parsed.pathname);
		const seriesId = match?.[1] ?? "";
		const spec = config.inaSeries[seriesId];
		if (!spec || spec === "error") {
			return {
				status: 500,
				body: "Upstream INA error",
				contentType: "text/plain",
			};
		}
		if (spec.status && spec.status >= 400) {
			return {
				status: spec.status,
				body: "INA HTTP error",
				contentType: "text/plain",
			};
		}
		const unit = spec.unit ?? "m";
		return {
			status: 200,
			body: JSON.stringify({
				id: Number(seriesId),
				unidades: { abrev: unit, nombre: unit === "cm" ? "Centímetros" : "Metros" },
				observaciones: spec.observations ?? [],
			}),
			contentType: "application/json",
		};
	}

	if (parsed.hostname === "www.meteorologia.gov.py") {
		if (parsed.pathname.endsWith("/indexconvencional.php")) {
			if (config.dmhIndexStatus >= 400) {
				return {
					status: config.dmhIndexStatus,
					body: "DMH index unavailable",
					contentType: "text/plain",
				};
			}
			return {
				status: 200,
				body: renderDmhIndexHtml(config.dmhIndexEntries),
				contentType: "text/html; charset=utf-8",
			};
		}

		if (parsed.pathname.endsWith("/vermas_convencional.php")) {
			const code = parsed.searchParams.get("code") ?? "";
			const spec = config.dmhStations[code];
			if (!spec || spec === "error") {
				return {
					status: 500,
					body: "DMH station error",
					contentType: "text/plain",
				};
			}
			if (spec.status && spec.status >= 400) {
				return {
					status: spec.status,
					body: "DMH HTTP error",
					contentType: "text/plain",
				};
			}
			return {
				status: 200,
				body: renderDmhVermasHtml(spec),
				contentType: "text/html; charset=utf-8",
			};
		}
	}

	if (parsed.hostname === "contenidosweb.prefecturanaval.gob.ar") {
		return {
			status: config.pnaStatus,
			body: config.pnaHtml,
			contentType: "text/html; charset=utf-8",
		};
	}

	return {
		status: 500,
		body: `Unexpected upstream URL: ${url}`,
		contentType: "text/plain",
	};
}

function createMockFetch(config: Required<MockUpstreamConfig>): FetchFn {
	return async (input) => {
		const url =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.toString()
					: input.url;
		const resolved = resolveMockBodyAndStatus(url, config);
		return new Response(resolved.body, {
			status: resolved.status,
			headers: { "Content-Type": resolved.contentType },
		});
	};
}

describe("Hydrometry M3 D1 persistence, Snapshot API & Cron integration", () => {
	const db = createDb(env.DB);

	beforeEach(async () => {
		await db.delete(hydrometryTrendPoints);
		await db.delete(hydrometryStations);
		await db.delete(hydrometrySyncRuns);
	});

	it("returns a valid cold-DB snapshot with pending stations and null sync timestamps", async () => {
		const response = await SELF.fetch("http://example.com/api/hydrometry/snapshot");
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");

		const body = await response.json();
		const snapshot = hydrometrySnapshotResponseSchema.parse(body);

		expect(snapshot.lastSyncAt).toBeNull();
		expect(snapshot.lastSuccessfulSyncAt).toBeNull();
		expect(snapshot.stations.map((s) => s.id)).toEqual(
			STATION_CATALOG.map((s) => s.id),
		);
		for (const station of snapshot.stations) {
			expect(station.syncStatus).toBe("pending");
			expect(station.reading).toBeNull();
			expect(station.lastError).toBeNull();
		}

		expect(snapshot.upstreamTrends).toHaveLength(2);
		for (const trend of snapshot.upstreamTrends) {
			expect(trend.rangeDays).toBe(7);
			expect(trend.points).toEqual([]);
			expect(trend.latestLevelMeters).toBeNull();
			expect(trend.earliestLevelMeters).toBeNull();
			expect(trend.deltaMeters).toBeNull();
			expect(trend.trendDirection).toBeNull();
			expect(trend.floodRiseApproaching).toBe(false);
		}
	});

	it("persists normalized readings and <= 1 upstream trend per river in D1, serving them via GET /api/hydrometry/snapshot", async () => {
		const mockConfig = buildDefaultMockConfig(BASE_NOW);
		const hydrometry = createHydrometryModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch(mockConfig),
		});

		const syncResult = await hydrometry.syncLatestData("manual");
		expect(syncResult.trigger).toBe("manual");
		expect(syncResult.status).toBe("ok");
		expect(syncResult.totalStations).toBe(STATION_CATALOG.length);
		expect(syncResult.succeededCount).toBe(STATION_CATALOG.length);
		expect(syncResult.failedCount).toBe(0);

		const dbStations = await db.select().from(hydrometryStations);
		const dbTrendPoints = await db
			.select()
			.from(hydrometryTrendPoints)
			.orderBy(asc(hydrometryTrendPoints.observedAt));
		const dbRuns = await db.select().from(hydrometrySyncRuns);

		expect(dbStations).toHaveLength(STATION_CATALOG.length);
		expect(dbRuns).toHaveLength(1);
		expect(dbRuns[0].trigger).toBe("manual");
		expect(dbRuns[0].status).toBe("ok");

		const trendStationIds = new Set(dbTrendPoints.map((p) => p.stationId));
		expect(trendStationIds).toEqual(
			new Set(["ina-mision-la-paz", "dmh-concepcion"]),
		);
		expect(dbTrendPoints.length).toBe(32);

		const fetchSpy = vi.spyOn(globalThis, "fetch");
		try {
			const response = await SELF.fetch(
				"http://example.com/api/hydrometry/snapshot",
			);
			expect(response.status).toBe(200);
			expect(fetchSpy).not.toHaveBeenCalled();
			const snapshot = hydrometrySnapshotResponseSchema.parse(
				await response.json(),
			);

		expect(snapshot.lastSyncAt).toBe(BASE_NOW.toISOString());
		expect(snapshot.lastSuccessfulSyncAt).toBe(BASE_NOW.toISOString());

		const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion");
		const remanso = snapshot.stations.find((s) => s.id === "dmh-remanso");
		const guemes = snapshot.stations.find((s) => s.id === "ina-villa-guemes");
		expect(asuncion?.reading?.levelMeters).toBe(3.42);
		expect(remanso?.isProxied).toBe(true);
		expect(remanso?.proxySourceStationId).toBe("dmh-asuncion");
		expect(remanso?.reading?.levelMeters).toBe(3.42);
		expect(guemes?.reading?.rawUnit).toBe("cm");
		expect(guemes?.reading?.levelMeters).toBe(2.1);

		expect(snapshot.upstreamTrends).toHaveLength(2);
		const pilcomayoTrend = snapshot.upstreamTrends.find(
			(t) => t.river === "pilcomayo",
		);
		const paraguayTrend = snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		);
		expect(pilcomayoTrend?.stationId).toBe("ina-mision-la-paz");
		expect(pilcomayoTrend?.points).toHaveLength(24);
		expect(pilcomayoTrend?.trendDirection).toBe("rising");
		expect(pilcomayoTrend?.floodRiseApproaching).toBe(true);

		expect(paraguayTrend?.stationId).toBe("dmh-concepcion");
		expect(paraguayTrend?.points).toHaveLength(8);
		expect(paraguayTrend?.trendDirection).toBe("rising");
		expect(paraguayTrend?.floodRiseApproaching).toBe(true);
		} finally {
			fetchSpy.mockRestore();
		}
	});

	it("updates cached data idempotently without duplicating trend points and orders same-timestamp runs deterministically", async () => {
		const mockConfig = buildDefaultMockConfig(BASE_NOW);
		let currentTime = new Date(BASE_NOW.getTime());
		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(mockConfig),
		});

		await hydrometry.syncLatestData("manual");
		const countAfterFirst = (await db.select().from(hydrometryTrendPoints))
			.length;
		expect(countAfterFirst).toBe(32);

		// Re-run with a revised value on the latest existing point and 1 new later point
		const inaMlp = mockConfig.inaSeries["32025"];
		if (inaMlp && inaMlp !== "error" && inaMlp.observations) {
			inaMlp.observations[inaMlp.observations.length - 1].valor = 5.6;
			inaMlp.observations.push({
				timestart: new Date(BASE_NOW.getTime() + 1_800_000).toISOString(),
				valor: 5.65,
			});
		}

		currentTime = new Date(BASE_NOW.getTime() + 1_800_000);
		await hydrometry.syncLatestData("cron");

		const pointsAfterSecond = await db
			.select()
			.from(hydrometryTrendPoints)
			.where(eq(hydrometryTrendPoints.stationId, "ina-mision-la-paz"))
			.orderBy(asc(hydrometryTrendPoints.observedAt));

		expect(pointsAfterSecond).toHaveLength(25);
		expect(pointsAfterSecond[pointsAfterSecond.length - 1].levelMeters).toBe(
			5.65,
		);
		expect(pointsAfterSecond[pointsAfterSecond.length - 2].levelMeters).toBe(
			5.6,
		);

		const runs = await db.select().from(hydrometrySyncRuns);
		expect(runs).toHaveLength(2);

		// Advance clock and confirm latest run metadata reflects newer run,
		// then run a second same-millisecond sync to verify deterministic (completedAt, id) tie-breaking
		currentTime = new Date(BASE_NOW.getTime() + 3_600_000);
		await hydrometry.syncLatestData("manual");

		const failingSameMsConfig = buildDefaultMockConfig(currentTime);
		for (const key of Object.keys(failingSameMsConfig.inaSeries)) {
			failingSameMsConfig.inaSeries[key] = "error";
		}
		for (const key of Object.keys(failingSameMsConfig.dmhStations)) {
			failingSameMsConfig.dmhStations[key] = "error";
		}
		failingSameMsConfig.dmhIndexStatus = 500;
		const sameMsFailingModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(failingSameMsConfig),
		});
		await sameMsFailingModule.syncLatestData("cron");

		const snapshot = await hydrometry.getSnapshot();
		expect(snapshot.lastSyncAt).toBe(currentTime.toISOString());
		expect(snapshot.lastSuccessfulSyncAt).toBe(currentTime.toISOString());
		expect(
			snapshot.stations.every((station) => station.syncStatus === "stale"),
		).toBe(true);
	});

	it("prunes trend points older than 7 days for both instant and day precision and removes non-upstream trend rows", async () => {
		let currentTime = new Date(BASE_NOW.getTime());
		const mockConfig = buildDefaultMockConfig(currentTime);
		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(mockConfig),
		});

		await hydrometry.syncLatestData("manual");

		// Seed a stray non-upstream station trend point directly in D1 to ensure orphan pruning works
		await db.insert(hydrometryTrendPoints).values({
			stationId: "ina-puerto-pilcomayo-sat",
			observedAt: currentTime.toISOString(),
			levelMeters: 5.1,
			timePrecision: "instant",
			updatedAt: currentTime.toISOString(),
		});

		// Advance time by 3 days without adding older points
		currentTime = new Date(BASE_NOW.getTime() + 3 * 86_400_000);
		const laterConfig = buildDefaultMockConfig(currentTime);
		const laterHydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(laterConfig),
		});

		await laterHydrometry.syncLatestData("cron");

		const instantCutoffIso = new Date(
			currentTime.getTime() - 7 * 86_400_000,
		).toISOString();
		const dayCutoffDate = new Date(currentTime.getTime() - 7 * 86_400_000);
		const dayCutoffIso = new Date(
			Date.UTC(
				dayCutoffDate.getUTCFullYear(),
				dayCutoffDate.getUTCMonth(),
				dayCutoffDate.getUTCDate(),
				0,
				0,
				0,
				0,
			),
		).toISOString();

		const allRemaining = await db
			.select()
			.from(hydrometryTrendPoints)
			.orderBy(asc(hydrometryTrendPoints.observedAt));

		expect(
			allRemaining.some((row) => row.stationId === "ina-puerto-pilcomayo-sat"),
		).toBe(false);

		const mlpRemaining = allRemaining.filter(
			(row) => row.stationId === "ina-mision-la-paz",
		);
		const concepcionRemaining = allRemaining.filter(
			(row) => row.stationId === "dmh-concepcion",
		);

		expect(mlpRemaining.every((row) => row.observedAt >= instantCutoffIso)).toBe(
			true,
		);
		expect(
			concepcionRemaining.every((row) => row.observedAt >= dayCutoffIso),
		).toBe(true);
		// Concepción keeps all 8 days (t-7d through t0) when pruned with dayCutoffIso
		expect(concepcionRemaining.length).toBe(8);
	});

	it("preserves cached readings and trend points as stale on partial failure, marks never-fetched failures as error, and keeps lastSuccessfulSyncAt unchanged on 0-success runs", async () => {
		// Case 1: Never-fetched failure marks failed stations as "error" with reading: null
		const initialPartialConfig = buildDefaultMockConfig(BASE_NOW);
		initialPartialConfig.dmhStations["2000086211"] = "error";
		let currentTime = new Date(BASE_NOW.getTime());

		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(initialPartialConfig),
		});

		const firstRun = await hydrometry.syncLatestData("manual");
		expect(firstRun.status).toBe("partial");
		expect(firstRun.succeededCount).toBe(9);
		expect(firstRun.failedCount).toBe(1);

		const firstSnapshot = await hydrometry.getSnapshot();
		const villetaFirst = firstSnapshot.stations.find(
			(s) => s.id === "dmh-villeta",
		);
		expect(villetaFirst?.syncStatus).toBe("error");
		expect(villetaFirst?.reading).toBeNull();
		expect(villetaFirst?.lastError).toBeTruthy();

		// Case 2: Full success populates all 10 stations including Villeta and both upstream trends
		currentTime = new Date(BASE_NOW.getTime() + 3_600_000);
		const fullSuccessConfig = buildDefaultMockConfig(currentTime);
		const successModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(fullSuccessConfig),
		});
		const secondRun = await successModule.syncLatestData("manual");
		expect(secondRun.status).toBe("ok");
		const lastSuccessTime = currentTime.toISOString();

		// Case 3: Partial upstream outage on Asunción (affecting Remanso) and Misión La Paz preserves cached reading + trend points as "stale"
		currentTime = new Date(BASE_NOW.getTime() + 2 * 3_600_000);
		const partialOutageConfig = buildDefaultMockConfig(currentTime);
		partialOutageConfig.dmhStations["2000086218"] = "error";
		partialOutageConfig.inaSeries["32025"] = "error";

		const partialModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(partialOutageConfig),
		});
		const thirdRun = await partialModule.syncLatestData("cron");
		expect(thirdRun.status).toBe("partial");
		expect(thirdRun.succeededCount).toBe(7);
		expect(thirdRun.failedCount).toBe(3);

		const partialSnapshot = await partialModule.getSnapshot();
		const asuncionStale = partialSnapshot.stations.find(
			(s) => s.id === "dmh-asuncion",
		);
		const remansoStale = partialSnapshot.stations.find(
			(s) => s.id === "dmh-remanso",
		);
		const mlpStale = partialSnapshot.stations.find(
			(s) => s.id === "ina-mision-la-paz",
		);
		expect(asuncionStale?.syncStatus).toBe("stale");
		expect(asuncionStale?.reading?.levelMeters).toBe(3.42);
		expect(asuncionStale?.lastError).toBeTruthy();
		expect(remansoStale?.syncStatus).toBe("stale");
		expect(remansoStale?.reading?.levelMeters).toBe(3.42);
		expect(mlpStale?.syncStatus).toBe("stale");
		expect(mlpStale?.reading).not.toBeNull();

		const pilcomayoCachedTrend = partialSnapshot.upstreamTrends.find(
			(t) => t.river === "pilcomayo",
		);
		expect(pilcomayoCachedTrend?.points.length).toBeGreaterThan(0);
		expect(pilcomayoCachedTrend?.latestLevelMeters).not.toBeNull();
		expect(partialSnapshot.lastSuccessfulSyncAt).toBe(
			currentTime.toISOString(),
		);
		const previousSuccessIso = currentTime.toISOString();

		// Case 4: Total outage (0 succeeded) leaves lastSuccessfulSyncAt unchanged and marks all stations stale
		currentTime = new Date(BASE_NOW.getTime() + 3 * 3_600_000);
		const totalOutageConfig: Required<MockUpstreamConfig> = {
			inaSeries: {
				"6950": "error",
				"55": "error",
				"6951": "error",
				"33396": "error",
				"32025": "error",
			},
			dmhIndexStatus: 500,
			dmhIndexEntries: [],
			dmhStations: {
				"2000086218": "error",
				"2000086219": "error",
				"2000086211": "error",
				"2000086134": "error",
			},
			pnaStatus: 500,
			pnaHtml: "",
		};

		const outageModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(totalOutageConfig),
		});
		const fourthRun = await outageModule.syncLatestData("cron");
		expect(fourthRun.status).toBe("error");
		expect(fourthRun.succeededCount).toBe(0);
		expect(fourthRun.failedCount).toBe(10);

		const outageSnapshot = await outageModule.getSnapshot();
		expect(outageSnapshot.lastSyncAt).toBe(currentTime.toISOString());
		expect(outageSnapshot.lastSuccessfulSyncAt).toBe(previousSuccessIso);
		expect(outageSnapshot.lastSuccessfulSyncAt).not.toBe(lastSuccessTime);
		for (const station of outageSnapshot.stations) {
			expect(station.syncStatus).toBe("stale");
			expect(station.reading).not.toBeNull();
			expect(station.lastError).toBeTruthy();
		}
	});

	it("executes scheduled cron sync via worker.scheduled and persists D1 snapshot", async () => {
		const now = new Date();
		const mockConfig = buildDefaultMockConfig(now);
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(createMockFetch(mockConfig) as typeof fetch);

		try {
			const controller = createScheduledController({
				cron: "0 * * * *",
				scheduledTime: now.getTime(),
			});
			const ctx = createExecutionContext();

			await worker.scheduled(controller, env, ctx);
			await waitOnExecutionContext(ctx);
		} finally {
			fetchSpy.mockRestore();
		}

		const runs = await db.select().from(hydrometrySyncRuns);
		expect(runs).toHaveLength(1);
		expect(runs[0].trigger).toBe("cron");
		expect(runs[0].status).toBe("ok");
		expect(runs[0].succeededCount).toBe(STATION_CATALOG.length);

		const snapshotFetchSpy = vi.spyOn(globalThis, "fetch");
		try {
			const response = await SELF.fetch(
				"http://example.com/api/hydrometry/snapshot",
			);
			expect(response.status).toBe(200);
			expect(snapshotFetchSpy).not.toHaveBeenCalled();
			const snapshot = hydrometrySnapshotResponseSchema.parse(
				await response.json(),
			);
			expect(snapshot.lastSyncAt).toBe(runs[0].completedAt);
			expect(snapshot.lastSuccessfulSyncAt).toBe(runs[0].completedAt);
			expect(snapshot.stations.every((s) => s.syncStatus === "ok")).toBe(true);
		} finally {
			snapshotFetchSpy.mockRestore();
		}
	});

	it("enforces R4 scope exclusion (ignores query filters, returns 404 on historical paths) and preserves Hono AppType RPC", async () => {
		const mockConfig = buildDefaultMockConfig(BASE_NOW);
		const hydrometry = createHydrometryModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch(mockConfig),
		});
		await hydrometry.syncLatestData("manual");

		// Query parameters must NOT filter stations, rivers, or trend dates
		const filteredAttempt = await SELF.fetch(
			"http://example.com/api/hydrometry/snapshot?river=pilcomayo&stationId=ina-mision-la-paz&from=2026-12-01&to=2026-12-02&limit=1",
		);
		expect(filteredAttempt.status).toBe(200);
		const snapshot = hydrometrySnapshotResponseSchema.parse(
			await filteredAttempt.json(),
		);
		expect(snapshot.stations).toHaveLength(STATION_CATALOG.length);
		expect(snapshot.upstreamTrends.map((t) => t.river)).toEqual([
			"pilcomayo",
			"paraguay",
		]);

		// Historical / write endpoints do not exist
		const historyRes = await SELF.fetch("http://example.com/api/hydrometry/history");
		expect(historyRes.status).toBe(404);

		const postRes = await SELF.fetch("http://example.com/api/hydrometry/snapshot", {
			method: "POST",
		});
		expect(postRes.status).toBe(404);

		// Hono AppType RPC client compiles and works for both system and hydrometry routes
		const client = hc<AppType>("http://example.com", {
			fetch: SELF.fetch.bind(SELF),
		});
		const healthRes = await client.api.health.$get();
		expect(healthRes.status).toBe(200);
		const rpcSnapshotRes = await client.api.hydrometry.snapshot.$get();
		expect(rpcSnapshotRes.status).toBe(200);
		const rpcSnapshot = hydrometrySnapshotResponseSchema.parse(
			await rpcSnapshotRes.json(),
		);
		expect(rpcSnapshot.stations).toHaveLength(STATION_CATALOG.length);
	});
});
