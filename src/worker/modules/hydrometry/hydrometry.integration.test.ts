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
import { createHydrometryRepository } from "./hydrometry.repository";
import {
	hydrometrySourceState,
	hydrometryStations,
	hydrometrySyncRuns,
	hydrometryTrendPoints,
} from "./hydrometry.schema";
import type { FetchFn } from "./sources/types";

// Anchor to UTC midnight of the run day: DMH dates derive from the UTC calendar
// day, while snapshots fetched via SELF use the real now. A relative offset
// (e.g. now - 1h) crosses into the previous UTC day during 00:00-01:00 UTC and
// shifts the 7-day day-precision window, dropping the oldest DMH point.
const BASE_NOW = (() => {
	const now = new Date();
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
})();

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

function removeDmhIndexEntry(
	config: Required<MockUpstreamConfig>,
	code: string,
): void {
	config.dmhIndexEntries = config.dmhIndexEntries.filter(
		(entry) => entry.code !== code,
	);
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
		await db.delete(hydrometrySourceState);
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

		expect(
			snapshot.referenceLevels.map((mark) => [
				mark.label,
				mark.levelMeters,
				mark.stationId,
			]),
		).toEqual([
			["1983", 9.22, "ina-puerto-pilcomayo-pna"],
			["1992", 8.8, "ina-puerto-pilcomayo-pna"],
			["2014", 7.85, "ina-puerto-pilcomayo-pna"],
			["2019", 8.03, "ina-puerto-pilcomayo-pna"],
			["Altura de la defensa", 10.4, "ina-puerto-pilcomayo-pna"],
		]);
		for (const mark of snapshot.referenceLevels) {
			if (mark.label === "Altura de la defensa") {
				expect(mark.peakObservedAt).toBeNull();
			} else {
				expect(mark.peakObservedAt).not.toBeNull();
			}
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

		await db
			.update(hydrometrySourceState)
			.set({ nextAttemptAt: new Date(Date.now() + 3_600_000).toISOString() });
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
		const guemes = snapshot.stations.find((s) => s.id === "ina-villa-guemes");
		expect(asuncion?.reading?.levelMeters).toBe(3.42);
		expect(
			snapshot.stations.find((s) => s.id === "dmh-remanso"),
		).toBeUndefined();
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

	it("persists suspicious jump quality warnings, serves them in the snapshot, and clears them on a normal update", async () => {
		const mockConfig = buildDefaultMockConfig(BASE_NOW);
		mockConfig.inaSeries["6950"] = {
			unit: "m",
			observations: [
				{
					timestart: new Date(
						BASE_NOW.getTime() - 4 * 3_600_000,
					).toISOString(),
					valor: 8.04,
				},
				{
					timestart: BASE_NOW.toISOString(),
					valor: 1.22,
				},
			],
		};
		let currentTime = new Date(BASE_NOW.getTime());
		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(mockConfig),
		});

		await hydrometry.syncLatestData("manual");

		const [jumpRow] = await db
			.select()
			.from(hydrometryStations)
			.where(eq(hydrometryStations.id, "ina-puerto-pilcomayo-sat"));
		expect(jumpRow?.levelMeters).toBe(1.22);
		expect(jumpRow?.qualityWarning).toBe("suspicious_jump");

		const jumpSnapshot = await hydrometry.getSnapshot();
		const jumpStation = jumpSnapshot.stations.find(
			(station) => station.id === "ina-puerto-pilcomayo-sat",
		);
		expect(jumpStation?.reading?.levelMeters).toBe(1.22);
		expect(jumpStation?.reading?.qualityWarning).toBe("suspicious_jump");

		currentTime = new Date(BASE_NOW.getTime() + 3_600_000);
		mockConfig.inaSeries["6950"] = {
			unit: "m",
			observations: [
				{
					timestart: new Date(currentTime.getTime() - 4 * 3_600_000).toISOString(),
					valor: 1.2,
				},
				{
					timestart: currentTime.toISOString(),
					valor: 1.22,
				},
			],
		};
		await hydrometry.syncLatestData("cron");

		const [normalRow] = await db
			.select()
			.from(hydrometryStations)
			.where(eq(hydrometryStations.id, "ina-puerto-pilcomayo-sat"));
		expect(normalRow?.qualityWarning).toBeNull();
		const normalSnapshot = await hydrometry.getSnapshot();
		const normalStation = normalSnapshot.stations.find(
			(station) => station.id === "ina-puerto-pilcomayo-sat",
		);
		expect(normalStation?.reading?.qualityWarning).toBeNull();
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
		for (const station of snapshot.stations) {
			if (station.id === "ina-puerto-pilcomayo-pna") {
				expect(station.syncStatus).toBe("ok");
				expect(station.reading).not.toBeNull();
				expect(station.lastError).toBeNull();
			} else {
				expect(station.syncStatus).toBe("stale");
			}
		}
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
		removeDmhIndexEntry(initialPartialConfig, "2000086211");
		initialPartialConfig.dmhStations["2000086211"] = "error";
		let currentTime = new Date(BASE_NOW.getTime());

		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(initialPartialConfig),
		});

		const firstRun = await hydrometry.syncLatestData("manual");
		expect(firstRun.status).toBe("partial");
		expect(firstRun.succeededCount).toBe(8);
		expect(firstRun.failedCount).toBe(1);

		const firstSnapshot = await hydrometry.getSnapshot();
		const villetaFirst = firstSnapshot.stations.find(
			(s) => s.id === "dmh-villeta",
		);
		expect(villetaFirst?.syncStatus).toBe("error");
		expect(villetaFirst?.reading).toBeNull();
		expect(villetaFirst?.lastError).toBeTruthy();

		// Case 2: Full success populates all 9 stations including Villeta and both upstream trends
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

		// Case 3: Partial upstream outage on Asunción and Misión La Paz preserves cached reading + trend points as "stale"
		currentTime = new Date(BASE_NOW.getTime() + 2 * 3_600_000);
		const partialOutageConfig = buildDefaultMockConfig(currentTime);
		removeDmhIndexEntry(partialOutageConfig, "2000086218");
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
		expect(thirdRun.failedCount).toBe(2);

		const partialSnapshot = await partialModule.getSnapshot();
		const asuncionStale = partialSnapshot.stations.find(
			(s) => s.id === "dmh-asuncion",
		);
		const mlpStale = partialSnapshot.stations.find(
			(s) => s.id === "ina-mision-la-paz",
		);
		expect(asuncionStale?.syncStatus).toBe("stale");
		expect(asuncionStale?.reading?.levelMeters).toBe(3.42);
		expect(asuncionStale?.lastError).toBeTruthy();
		expect(
			partialSnapshot.stations.find((s) => s.id === "dmh-remanso"),
		).toBeUndefined();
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
		expect(fourthRun.failedCount).toBe(9);

		const outageSnapshot = await outageModule.getSnapshot();
		expect(outageSnapshot.lastSyncAt).toBe(currentTime.toISOString());
		expect(outageSnapshot.lastSuccessfulSyncAt).toBe(previousSuccessIso);
		expect(outageSnapshot.lastSuccessfulSyncAt).not.toBe(lastSuccessTime);
		for (const station of outageSnapshot.stations) {
			expect(station.reading).not.toBeNull();
			if (station.id === "ina-puerto-pilcomayo-pna") {
				expect(station.syncStatus).toBe("ok");
				expect(station.lastError).toBeNull();
			} else {
				expect(station.syncStatus).toBe("stale");
				expect(station.lastError).toBeTruthy();
			}
		}
	});

	it("keeps a fresh cached PNA reading ok on transient failure, logs the error, and marks it stale after 12h", async () => {
		let currentTime = new Date(BASE_NOW.getTime());
		const config = buildDefaultMockConfig(currentTime);
		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(config),
		});
		await hydrometry.syncLatestData("manual");
		const baselinePna = (await hydrometry.getSnapshot()).stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-pna",
		);
		expect(baselinePna?.syncStatus).toBe("ok");
		expect(baselinePna?.reading).not.toBeNull();

		currentTime = new Date(BASE_NOW.getTime() + 3_600_000);
		config.inaSeries["55"] = "error";
		const warnings: Array<{ message: string; meta?: Record<string, unknown> }> =
			[];
		const failingModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(config),
			logger: {
				debug: () => undefined,
				info: () => undefined,
				warn: (message, meta) => {
					warnings.push({ message, meta });
				},
				error: () => undefined,
			},
		});
		await failingModule.syncLatestData("cron");

		const freshSnapshot = await failingModule.getSnapshot();
		const freshPna = freshSnapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-pna",
		);
		expect(freshPna?.syncStatus).toBe("ok");
		expect(freshPna?.lastError).toBeNull();
		expect(freshPna?.reading?.observedAt).toBe(
			baselinePna?.reading?.observedAt,
		);
		expect(
			warnings.some(
				(entry) =>
					entry.message ===
						"Hydrometry sync failed; keeping fresh cached PNA reading" &&
					typeof entry.meta?.error === "string" &&
					entry.meta.error.length > 0,
			),
		).toBe(true);

		currentTime = new Date(BASE_NOW.getTime() + 13 * 3_600_000);
		const staleModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(config),
		});
		await staleModule.syncLatestData("cron");

		const staleSnapshot = await staleModule.getSnapshot();
		const stalePna = staleSnapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-pna",
		);
		expect(stalePna?.syncStatus).toBe("stale");
		expect(stalePna?.lastError).toBeTruthy();
		expect(stalePna?.reading?.observedAt).toBe(
			baselinePna?.reading?.observedAt,
		);
	});

	it("executes scheduled cron sync via worker.scheduled and persists D1 snapshot", async () => {
		const now = new Date();
		const mockConfig = buildDefaultMockConfig(now);
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(createMockFetch(mockConfig) as typeof fetch);

		try {
			const controller = createScheduledController({
				cron: "* * * * *",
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

	it("schedules sources by individual cadence with leases, exponential backoff, and recovery", async () => {
		let currentTime = new Date(BASE_NOW.getTime());
		const config = buildDefaultMockConfig(BASE_NOW);
		const fetchSpy = vi.fn(createMockFetch(config));
		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: fetchSpy,
		});

		const first = await hydrometry.runScheduledSync();
		expect(first?.status).toBe("ok");
		expect(first?.sourceIds).toEqual([
			"pna",
			"ina-recent",
			"ina-full",
			"dmh-index",
			"dmh-concepcion",
		]);
		expect(first?.succeededCount).toBe(STATION_CATALOG.length);

		let states = await db.select().from(hydrometrySourceState);
		expect(
			states.find((state) => state.sourceId === "pna")?.nextAttemptAt,
		).toBe(new Date(BASE_NOW.getTime() + 15 * 60_000).toISOString());

		const callsAfterFirst = fetchSpy.mock.calls.length;
		expect(await hydrometry.runScheduledSync()).toBeNull();
		expect(fetchSpy.mock.calls.length).toBe(callsAfterFirst);

		// At +1 minute no source is due (PNA cadence is 15 minutes)
		currentTime = new Date(BASE_NOW.getTime() + 60_000);
		expect(await hydrometry.runScheduledSync()).toBeNull();

		// At +5 minutes only INA recent is due; PNA waits for its 15 minute cadence
		currentTime = new Date(BASE_NOW.getTime() + 5 * 60_000);
		const recentRun = await hydrometry.runScheduledSync();
		expect(recentRun?.sourceIds).toEqual(["ina-recent"]);
		expect(recentRun?.totalStations).toBe(4);

		// At +10 minutes DMH index joins in while PNA / INA full / Concepción remain parked
		currentTime = new Date(BASE_NOW.getTime() + 10 * 60_000);
		const dmhIndexRun = await hydrometry.runScheduledSync();
		expect(dmhIndexRun?.sourceIds).toEqual(["ina-recent", "dmh-index"]);
		expect(dmhIndexRun?.totalStations).toBe(7);

		// Fail PNA at +15m and verify exponential backoff pushes its next attempt out
		currentTime = new Date(BASE_NOW.getTime() + 15 * 60_000);
		config.inaSeries["55"] = { status: 500 };
		const pnaFailure1 = await hydrometry.runScheduledSync();
		expect(pnaFailure1?.sourceIds).toContain("pna");
		expect(pnaFailure1?.status).toBe("partial");

		states = await db.select().from(hydrometrySourceState);
		let pnaState = states.find((state) => state.sourceId === "pna");
		expect(pnaState?.consecutiveFailures).toBe(1);
		expect(pnaState?.nextAttemptAt).toBe(
			new Date(currentTime.getTime() + 15 * 60_000).toISOString(),
		);

		// Backoff suppresses the next cycle before the 15m retry
		currentTime = new Date(BASE_NOW.getTime() + 16 * 60_000);
		expect(await hydrometry.runScheduledSync()).toBeNull();

		currentTime = new Date(BASE_NOW.getTime() + 30 * 60_000);
		await hydrometry.runScheduledSync();
		states = await db.select().from(hydrometrySourceState);
		pnaState = states.find((state) => state.sourceId === "pna");
		expect(pnaState?.consecutiveFailures).toBe(2);
		expect(pnaState?.nextAttemptAt).toBe(
			new Date(currentTime.getTime() + 30 * 60_000).toISOString(),
		);

		// Backoff is capped at 30 minutes and suppresses the next minute attempt
		currentTime = new Date(BASE_NOW.getTime() + 31 * 60_000);
		expect(await hydrometry.runScheduledSync()).toBeNull();

		// Recovery resets failure count and resumes the 15 minute cadence
		currentTime = new Date(BASE_NOW.getTime() + 60 * 60_000);
		config.inaSeries["55"] = {
			unit: "m",
			observations: buildDefaultObservations(
				currentTime,
				2,
				6.5,
				0.01,
				1,
			),
		};
		const recovery = await hydrometry.runScheduledSync();
		expect(recovery?.sourceIds).toContain("pna");
		states = await db.select().from(hydrometrySourceState);
		pnaState = states.find((state) => state.sourceId === "pna");
		expect(pnaState?.consecutiveFailures).toBe(0);
		expect(pnaState?.nextAttemptAt).toBe(
			new Date(currentTime.getTime() + 15 * 60_000).toISOString(),
		);
	});

	it("enforces atomic source leases across concurrent claims and releases", async () => {
		const repository = createHydrometryRepository({ db });
		const nowIso = BASE_NOW.toISOString();
		const ownerA = "owner-a";
		const ownerB = "owner-b";

		const firstClaim = await repository.claimSourceLease({
			sourceId: "pna",
			owner: ownerA,
			nowIso,
			leaseExpiresAtIso: new Date(BASE_NOW.getTime() + 60_000).toISOString(),
		});
		expect(firstClaim?.leaseOwner).toBe(ownerA);
		expect(firstClaim?.leaseExpiresAt).toBe(
			new Date(BASE_NOW.getTime() + 60_000).toISOString(),
		);

		const concurrentClaim = await repository.claimSourceLease({
			sourceId: "pna",
			owner: ownerB,
			nowIso,
			leaseExpiresAtIso: new Date(BASE_NOW.getTime() + 60_000).toISOString(),
		});
		expect(concurrentClaim).toBeNull();

		const expiredClaimTime = new Date(BASE_NOW.getTime() + 61_000);
		const expiredClaim = await repository.claimSourceLease({
			sourceId: "pna",
			owner: ownerB,
			nowIso: expiredClaimTime.toISOString(),
			leaseExpiresAtIso: new Date(
				expiredClaimTime.getTime() + 60_000,
			).toISOString(),
		});
		expect(expiredClaim?.leaseOwner).toBe(ownerB);

		// Stale owner release must not clear the new owner's lease
		await repository.releaseSourceLease({
			sourceId: "pna",
			owner: ownerA,
			nowIso: expiredClaimTime.toISOString(),
			succeeded: true,
			consecutiveFailures: 0,
			nextAttemptAtIso: new Date(
				expiredClaimTime.getTime() + 60_000,
			).toISOString(),
		});
		let states = await repository.getAllSourceStates();
		expect(states.find((state) => state.sourceId === "pna")?.leaseOwner).toBe(
			ownerB,
		);

		await repository.releaseSourceLease({
			sourceId: "pna",
			owner: ownerB,
			nowIso: expiredClaimTime.toISOString(),
			succeeded: true,
			consecutiveFailures: 0,
			nextAttemptAtIso: new Date(
				expiredClaimTime.getTime() + 60_000,
			).toISOString(),
		});
		states = await repository.getAllSourceStates();
		const released = states.find((state) => state.sourceId === "pna");
		expect(released?.leaseOwner).toBeNull();
		expect(released?.leaseExpiresAt).toBeNull();
		expect(released?.lastSuccessAt).toBe(expiredClaimTime.toISOString());
	});

	it("refreshes due sources on demand only after a previous sync and serves cached data without blocking", async () => {
		const coldFetch = vi.fn(createMockFetch(buildDefaultMockConfig(BASE_NOW)));
		const coldModule = createHydrometryModule({
			db,
			now: () => BASE_NOW,
			fetchFn: coldFetch,
		});
		expect(await coldModule.refreshDueSourcesIfStale()).toBeNull();
		expect(coldFetch).not.toHaveBeenCalled();

		let currentTime = new Date(BASE_NOW.getTime());
		const config = buildDefaultMockConfig(BASE_NOW);
		const fetchSpy = vi.fn(createMockFetch(config));
		const hydrometry = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: fetchSpy,
		});
		await hydrometry.runScheduledSync();
		const callsAfterScheduled = fetchSpy.mock.calls.length;
		expect(await hydrometry.refreshDueSourcesIfStale()).toBeNull();
		expect(fetchSpy.mock.calls.length).toBe(callsAfterScheduled);

		currentTime = new Date(BASE_NOW.getTime() + 60_000);
		expect(await hydrometry.refreshDueSourcesIfStale()).toBeNull();
		expect(fetchSpy.mock.calls.length).toBe(callsAfterScheduled);

		currentTime = new Date(BASE_NOW.getTime() + 5 * 60_000);
		const onDemand = await hydrometry.refreshDueSourcesIfStale();
		expect(onDemand?.sourceIds).toEqual(["ina-recent"]);
		expect(fetchSpy.mock.calls.length).toBeGreaterThan(callsAfterScheduled);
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

	it("preserves cached upstream trend points and snapshot metrics across multi-day partial outages (+2d and +8d) and prunes pre-outage rows upon recovery", async () => {
		let currentTime = new Date(BASE_NOW.getTime());
		const day0Config = buildDefaultMockConfig(currentTime);
		const day0Module = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(day0Config),
		});

		const day0Run = await day0Module.syncLatestData("manual");
		expect(day0Run.status).toBe("ok");

		const day0Snapshot = await day0Module.getSnapshot();
		const day0ParaguayTrend = day0Snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		);
		expect(day0ParaguayTrend?.points).toHaveLength(8);
		expect(day0ParaguayTrend?.latestLevelMeters).toBe(4.6);
		expect(day0ParaguayTrend?.deltaMeters).toBe(0.8);

		const day0ConcepcionRows = await db
			.select()
			.from(hydrometryTrendPoints)
			.where(eq(hydrometryTrendPoints.stationId, "dmh-concepcion"))
			.orderBy(asc(hydrometryTrendPoints.observedAt));
		expect(day0ConcepcionRows).toHaveLength(8);

		// Day +2: DMH outage (500) while INA stays live
		currentTime = new Date(BASE_NOW.getTime() + 2 * 86_400_000);
		const day2Config = buildDefaultMockConfig(currentTime);
		day2Config.dmhIndexStatus = 500;
		for (const key of Object.keys(day2Config.dmhStations)) {
			day2Config.dmhStations[key] = "error";
		}

		const day2Module = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(day2Config),
		});
		const day2Run = await day2Module.syncLatestData("cron");
		expect(day2Run.status).toBe("partial");

		const day2InstantCutoffIso = new Date(
			currentTime.getTime() - 7 * 86_400_000,
		).toISOString();
		const day2MlpRows = await db
			.select()
			.from(hydrometryTrendPoints)
			.where(eq(hydrometryTrendPoints.stationId, "ina-mision-la-paz"))
			.orderBy(asc(hydrometryTrendPoints.observedAt));
		expect(day2MlpRows.length).toBe(29);
		expect(
			day2MlpRows.every((row) => row.observedAt >= day2InstantCutoffIso),
		).toBe(true);
		expect(day2MlpRows[day2MlpRows.length - 1]?.observedAt).toBe(
			currentTime.toISOString(),
		);

		const day2ConcepcionRows = await db
			.select()
			.from(hydrometryTrendPoints)
			.where(eq(hydrometryTrendPoints.stationId, "dmh-concepcion"))
			.orderBy(asc(hydrometryTrendPoints.observedAt));
		expect(day2ConcepcionRows).toEqual(day0ConcepcionRows);

		const day2Snapshot = await day2Module.getSnapshot();
		const day2ConcepcionStation = day2Snapshot.stations.find(
			(s) => s.id === "dmh-concepcion",
		);
		const day2ParaguayTrend = day2Snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		);
		expect(day2ConcepcionStation?.syncStatus).toBe("stale");
		expect(day2ParaguayTrend?.points).toEqual(day0ParaguayTrend?.points);
		expect(day2ParaguayTrend?.latestLevelMeters).toBe(
			day0ParaguayTrend?.latestLevelMeters,
		);
		expect(day2ParaguayTrend?.deltaMeters).toBe(day0ParaguayTrend?.deltaMeters);

		// Day +8: DMH still down — cached D1 rows and snapshot trend remain intact
		currentTime = new Date(BASE_NOW.getTime() + 8 * 86_400_000);
		const day8OutageConfig = buildDefaultMockConfig(currentTime);
		day8OutageConfig.dmhIndexStatus = 500;
		for (const key of Object.keys(day8OutageConfig.dmhStations)) {
			day8OutageConfig.dmhStations[key] = "error";
		}

		const day8OutageModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(day8OutageConfig),
		});
		const day8OutageRun = await day8OutageModule.syncLatestData("cron");
		expect(day8OutageRun.status).toBe("partial");

		const day8ConcepcionRows = await db
			.select()
			.from(hydrometryTrendPoints)
			.where(eq(hydrometryTrendPoints.stationId, "dmh-concepcion"))
			.orderBy(asc(hydrometryTrendPoints.observedAt));
		expect(day8ConcepcionRows).toEqual(day0ConcepcionRows);

		const day8OutageSnapshot = await day8OutageModule.getSnapshot();
		const day8ParaguayTrend = day8OutageSnapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		);
		expect(day8ParaguayTrend?.points).toEqual(day0ParaguayTrend?.points);
		expect(day8ParaguayTrend?.latestLevelMeters).toBe(4.6);
		expect(day8ParaguayTrend?.deltaMeters).toBe(0.8);

		// Day +8 recovery: DMH returns fresh 8-day series, prunes pre-outage rows, and restores syncStatus="ok"
		const day8RecoveryConfig = buildDefaultMockConfig(currentTime);
		const day8Dates = Array.from({ length: 8 }, (_, idx) =>
			formatDmhDateFromIsoDayOffset(currentTime, idx - 7),
		);
		day8RecoveryConfig.dmhStations["2000086134"] = {
			name: "Concepción",
			categories: day8Dates,
			data: [3.5, 3.6, 3.7, 3.8, 3.9, 4.0, 4.1, 4.2],
		};
		const concepcionIndexEntry = day8RecoveryConfig.dmhIndexEntries.find(
			(entry) => entry.code === "2000086134",
		);
		if (concepcionIndexEntry) {
			concepcionIndexEntry.level = "4.20";
			concepcionIndexEntry.dateStr = day8Dates[day8Dates.length - 1];
		}

		const day8RecoveryModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(day8RecoveryConfig),
		});
		const day8RecoveryRun = await day8RecoveryModule.syncLatestData("cron");
		expect(day8RecoveryRun.status).toBe("ok");

		const day8CutoffDate = new Date(currentTime.getTime() - 7 * 86_400_000);
		const day8CutoffIso = new Date(
			Date.UTC(
				day8CutoffDate.getUTCFullYear(),
				day8CutoffDate.getUTCMonth(),
				day8CutoffDate.getUTCDate(),
				0,
				0,
				0,
				0,
			),
		).toISOString();

		const recoveredConcepcionRows = await db
			.select()
			.from(hydrometryTrendPoints)
			.where(eq(hydrometryTrendPoints.stationId, "dmh-concepcion"))
			.orderBy(asc(hydrometryTrendPoints.observedAt));
		expect(recoveredConcepcionRows).toHaveLength(8);
		expect(
			recoveredConcepcionRows.every((row) => row.observedAt >= day8CutoffIso),
		).toBe(true);

		const recoveredSnapshot = await day8RecoveryModule.getSnapshot();
		const recoveredConcepcionStation = recoveredSnapshot.stations.find(
			(s) => s.id === "dmh-concepcion",
		);
		const recoveredParaguayTrend = recoveredSnapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		);
		expect(recoveredConcepcionStation?.syncStatus).toBe("ok");
		expect(recoveredParaguayTrend?.points).toHaveLength(8);
		expect(recoveredParaguayTrend?.latestLevelMeters).toBe(4.2);
		expect(recoveredParaguayTrend?.deltaMeters).toBe(0.7);
	});

	it("preserves 100% of D1 trend points and snapshot trends for both rivers during a multi-day total outage (+2d)", async () => {
		let currentTime = new Date(BASE_NOW.getTime());
		const healthyConfig = buildDefaultMockConfig(currentTime);
		const healthyModule = createHydrometryModule({
			db,
			now: () => currentTime,
			fetchFn: createMockFetch(healthyConfig),
		});

		await healthyModule.syncLatestData("manual");
		const day0Rows = await db
			.select()
			.from(hydrometryTrendPoints)
			.orderBy(
				asc(hydrometryTrendPoints.stationId),
				asc(hydrometryTrendPoints.observedAt),
			);
		expect(day0Rows).toHaveLength(32);

		const day0Snapshot = await healthyModule.getSnapshot();
		const day0PilcomayoTrend = day0Snapshot.upstreamTrends.find(
			(t) => t.river === "pilcomayo",
		);
		const day0ParaguayTrend = day0Snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		);

		currentTime = new Date(BASE_NOW.getTime() + 2 * 86_400_000);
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
		const outageRun = await outageModule.syncLatestData("cron");
		expect(outageRun.status).toBe("error");
		expect(outageRun.succeededCount).toBe(0);

		const day2Rows = await db
			.select()
			.from(hydrometryTrendPoints)
			.orderBy(
				asc(hydrometryTrendPoints.stationId),
				asc(hydrometryTrendPoints.observedAt),
			);
		expect(day2Rows).toEqual(day0Rows);

		const day2Snapshot = await outageModule.getSnapshot();
		expect(
			day2Snapshot.stations.every((station) => station.syncStatus === "stale"),
		).toBe(true);
		expect(
			day2Snapshot.upstreamTrends.find((t) => t.river === "pilcomayo"),
		).toEqual(day0PilcomayoTrend);
		expect(
			day2Snapshot.upstreamTrends.find((t) => t.river === "paraguay"),
		).toEqual(day0ParaguayTrend);
	});

	it("logs and rethrows when worker.scheduled fails to persist to D1", async () => {
		const now = new Date();
		const mockConfig = buildDefaultMockConfig(now);
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockImplementation(createMockFetch(mockConfig) as typeof fetch);
		const consoleErrorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});

		const failingDb = {
			prepare() {
				throw new Error("D1 write failure");
			},
			batch() {
				return Promise.reject(new Error("D1 batch failure"));
			},
		} as unknown as D1Database;

		try {
			const controller = createScheduledController({
				cron: "0 * * * *",
				scheduledTime: now.getTime(),
			});
			const ctx = createExecutionContext();

			await expect(
				worker.scheduled(controller, { ...env, DB: failingDb }, ctx),
			).rejects.toThrow();

			expect(consoleErrorSpy).toHaveBeenCalledWith(
				expect.stringContaining("Scheduled hydrometry sync failed"),
			);
		} finally {
			consoleErrorSpy.mockRestore();
			fetchSpy.mockRestore();
		}
	});

	it("handles repository empty stationIds and unknown stationId guards cleanly", async () => {
		const repository = createHydrometryRepository({ db });
		expect(await repository.getTrendPointsForStations([])).toEqual([]);

		await expect(
			repository.persistSyncBatch({
				stationUpdates: [
					{
						stationId: "non-existent-station",
						syncStatus: "error",
						lastError: "test",
						reading: null,
						updatedAt: BASE_NOW.toISOString(),
					},
				],
				trendPoints: [],
				pruneCutoffs: {
					instantCutoffIso: BASE_NOW.toISOString(),
					dayCutoffIso: BASE_NOW.toISOString(),
					allowedUpstreamStationIds: ["ina-mision-la-paz", "dmh-concepcion"],
				},
				syncRun: {
					trigger: "manual",
					status: "error",
					succeededCount: 0,
					failedCount: 1,
					startedAt: BASE_NOW.toISOString(),
					completedAt: BASE_NOW.toISOString(),
					errorSummary: "test",
				},
			}),
		).rejects.toThrow("Unknown stationId in persistSyncBatch: non-existent-station");
	});

	it("rejects stale 7.5d INA and 8d DMH observations while preserving cached upstream readings and trend rows as stale", async () => {
		const initialConfig = buildDefaultMockConfig(BASE_NOW);
		const hydrometry = createHydrometryModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch(initialConfig),
		});
		await hydrometry.syncLatestData("manual");
		const day0TrendRows = await db
			.select()
			.from(hydrometryTrendPoints)
			.orderBy(
				asc(hydrometryTrendPoints.stationId),
				asc(hydrometryTrendPoints.observedAt),
			);

		// Next sync +8 days later returns only 7.5d-old INA Misión La Paz and 8d-old DMH Concepción readings
		const laterTime = new Date(BASE_NOW.getTime() + 8 * 86_400_000);
		const boundaryConfig = buildDefaultMockConfig(laterTime);
		const obs75dIso = new Date(
			laterTime.getTime() - 7.5 * 86_400_000,
		).toISOString();
		const obs8dDmhDate = formatDmhDateFromIsoDayOffset(laterTime, -8);

		boundaryConfig.inaSeries["32025"] = {
			unit: "m",
			observations: [{ timestart: obs75dIso, valor: 5.8 }],
		};
		boundaryConfig.dmhStations["2000086134"] = {
			name: "Concepción",
			categories: [obs8dDmhDate],
			data: [6.4],
		};

		const boundaryModule = createHydrometryModule({
			db,
			now: () => laterTime,
			fetchFn: createMockFetch(boundaryConfig),
		});
		const syncResult = await boundaryModule.syncLatestData("cron");
		expect(syncResult.status).toBe("partial");
		expect(syncResult.succeededCount).toBe(7);
		expect(syncResult.failedCount).toBe(2);

		const remainingTrendRows = await db
			.select()
			.from(hydrometryTrendPoints)
			.orderBy(
				asc(hydrometryTrendPoints.stationId),
				asc(hydrometryTrendPoints.observedAt),
			);
		expect(remainingTrendRows).toEqual(day0TrendRows);

		const snapshot = await boundaryModule.getSnapshot();
		const mlpStation = snapshot.stations.find(
			(s) => s.id === "ina-mision-la-paz",
		);
		const concepcionStation = snapshot.stations.find(
			(s) => s.id === "dmh-concepcion",
		);
		expect(mlpStation?.syncStatus).toBe("stale");
		expect(mlpStation?.reading?.levelMeters).toBe(5.45);
		expect(mlpStation?.lastError).toContain("stale observation");
		expect(concepcionStation?.syncStatus).toBe("stale");
		expect(concepcionStation?.reading?.levelMeters).toBe(4.6);
		expect(concepcionStation?.lastError).toContain("stale observation");

		expect(
			snapshot.upstreamTrends.find((t) => t.river === "pilcomayo")?.points,
		).toHaveLength(24);
		expect(
			snapshot.upstreamTrends.find((t) => t.river === "paraguay")?.points,
		).toHaveLength(8);
	});

	it("computes deltaMeters: 0 and trendDirection: steady in D1 buildUpstreamTrend when exactly 1 trend point exists in the 7-day window", async () => {
		const singlePointConfig = buildDefaultMockConfig(BASE_NOW);
		singlePointConfig.inaSeries["32025"] = {
			unit: "m",
			observations: [
				{
					timestart: new Date(BASE_NOW.getTime() - 3_600_000).toISOString(),
					valor: 4.15,
				},
			],
		};
		singlePointConfig.dmhStations["2000086134"] = {
			name: "Concepción",
			categories: [formatDmhDateFromIsoDayOffset(BASE_NOW, 0)],
			data: [6.05],
		};

		const hydrometry = createHydrometryModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch(singlePointConfig),
		});

		const syncResult = await hydrometry.syncLatestData("manual");
		expect(syncResult.status).toBe("ok");

		const snapshot = await hydrometry.getSnapshot();
		const pilcomayoTrend = snapshot.upstreamTrends.find(
			(t) => t.river === "pilcomayo",
		);
		const paraguayTrend = snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		);

		expect(pilcomayoTrend?.points).toHaveLength(1);
		expect(pilcomayoTrend?.latestLevelMeters).toBe(4.15);
		expect(pilcomayoTrend?.earliestLevelMeters).toBe(4.15);
		expect(pilcomayoTrend?.deltaMeters).toBe(0);
		expect(pilcomayoTrend?.trendDirection).toBe("steady");
		expect(pilcomayoTrend?.floodRiseApproaching).toBe(false);

		expect(paraguayTrend?.points).toHaveLength(1);
		expect(paraguayTrend?.latestLevelMeters).toBe(6.05);
		expect(paraguayTrend?.earliestLevelMeters).toBe(6.05);
		expect(paraguayTrend?.deltaMeters).toBe(0);
		expect(paraguayTrend?.trendDirection).toBe("steady");
		expect(paraguayTrend?.floodRiseApproaching).toBe(true);
	});
});
