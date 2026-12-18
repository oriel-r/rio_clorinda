import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	apiErrorResponseSchema,
	EXPECTED_STATION_CATALOG,
	type HydrometrySnapshotResponse,
	hydrometrySnapshotResponseSchema,
	UPSTREAM_TREND_RANGE_DAYS,
} from "../harness/contracts";
import {
	buildDmhIndexConvencionalHtml,
	buildDmhVermasHtml,
	buildIna4hObservations,
	buildInaSeriesPayload,
	buildPnaAlturasHtml,
	DMH_CONCEPCION_SKIPPED_DAYS_SPEC,
	INA_NOT_FOUND_BODY,
	INA_QUERY_ERROR_BODY,
} from "../harness/fixtures";
import {
	type AgencyFetchHarness,
	applyTestMigrations,
	fetchAndValidateSnapshot,
	installAgencyFetchMock,
	requestWorkerApi,
	runWorkerCron,
} from "../harness/worker-driver";

function expectSnapshotDataMatches(
	actual: HydrometrySnapshotResponse,
	baseline: HydrometrySnapshotResponse,
): void {
	expect(actual.stations).toHaveLength(baseline.stations.length);
	for (const baseStation of baseline.stations) {
		const candidate = actual.stations.find((s) => s.id === baseStation.id);
		expect(candidate, `Missing station ${baseStation.id}`).toBeDefined();
		expect(candidate!.reading?.levelMeters).toBe(
			baseStation.reading?.levelMeters,
		);
		expect(candidate!.reading?.observedAt).toBe(
			baseStation.reading?.observedAt,
		);
		expect(candidate!.reading?.floodStatus).toBe(
			baseStation.reading?.floodStatus,
		);
	}

	expect(actual.upstreamTrends).toHaveLength(baseline.upstreamTrends.length);
	for (const baseTrend of baseline.upstreamTrends) {
		const candidateTrend = actual.upstreamTrends.find(
			(t) => t.river === baseTrend.river,
		);
		expect(
			candidateTrend,
			`Missing upstream trend for ${baseTrend.river}`,
		).toBeDefined();
		expect(candidateTrend!.latestLevelMeters).toBe(
			baseTrend.latestLevelMeters,
		);
		expect(candidateTrend!.deltaMeters).toBe(baseTrend.deltaMeters);
		expect(candidateTrend!.points).toEqual(baseTrend.points);
	}
}

describe("Worker Hydrometry E2E — Tier 1 (Feature Coverage)", () => {
	let fetchHarness: AgencyFetchHarness;

	beforeEach(async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-12-13T19:05:00.000Z"));
		await applyTestMigrations();
		fetchHarness = installAgencyFetchMock();
	});

	afterEach(() => {
		fetchHarness.restore();
		vi.useRealTimers();
	});

	describe("FA1: Official AR/PY Sources & Station Matrix", () => {
		it("T1-FA1-01: ingests official AR (INA) and PY (DMH) sources covering Pilcomayo and Paraguay rivers", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			expect(snapshot.stations.length).toBeGreaterThanOrEqual(
				EXPECTED_STATION_CATALOG.length,
			);
			const rivers = new Set(snapshot.stations.map((s) => s.river));
			const countries = new Set(snapshot.stations.map((s) => s.country));
			expect(rivers).toEqual(new Set(["pilcomayo", "paraguay"]));
			expect(countries).toEqual(new Set(["AR", "PY"]));
		});

		it("T1-FA1-02: includes all required reference stations (Puerto Pilcomayo SAT & PNA, Asunción, Remanso)", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			for (const spec of EXPECTED_STATION_CATALOG.filter((s) => s.required)) {
				const station = snapshot.stations.find((s) => s.id === spec.id);
				expect(station, `Missing required station ${spec.id}`).toBeDefined();
				expect(station!.river).toBe(spec.river);
				expect(station!.country).toBe(spec.country);
				expect(station!.agency).toBe(spec.agency);
				expect(station!.role).toBe(spec.role);
				expect(station!.coordinates[0]).toBeCloseTo(spec.coordinates[0], 4);
				expect(station!.coordinates[1]).toBeCloseTo(spec.coordinates[1], 4);
				expect(station!.syncStatus).toBe("ok");
				expect(station!.reading).not.toBeNull();
			}
		});

		it("T1-FA1-03: includes additional reference stations (Itá Enramada, Villeta, Puerto Formosa, Villa Gral. Güemes)", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const additionalIds = [
				"dmh-ita-enramada",
				"dmh-villeta",
				"ina-formosa-sat",
				"ina-villa-guemes",
			];
			for (const id of additionalIds) {
				const spec = EXPECTED_STATION_CATALOG.find((s) => s.id === id)!;
				const station = snapshot.stations.find((s) => s.id === id);
				expect(station, `Missing reference station ${id}`).toBeDefined();
				expect(station!.coordinates[0]).toBeCloseTo(spec.coordinates[0], 4);
				expect(station!.coordinates[1]).toBeCloseTo(spec.coordinates[1], 4);
				expect(station!.reading).not.toBeNull();
			}
		});

		it("T1-FA1-04: activates PNA HTML fallback for Puerto Pilcomayo PNA when INA series/55 fails", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					55: { status: 500, body: { error: "INA upstream error" } },
				},
				pnaAlturas: {
					status: 200,
					body: buildPnaAlturasHtml("numeric", "6.91"),
					contentType: "text/html; charset=utf-8",
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pnaStation = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-pna",
			);
			expect(pnaStation).toBeDefined();
			expect(pnaStation!.syncStatus).toBe("ok");
			expect(pnaStation!.reading?.levelMeters).toBeCloseTo(6.91, 2);
			expect(pnaStation!.reading?.dailyDeltaMeters).toBeCloseTo(0.05, 2);
			expect(pnaStation!.reading?.deltaPeriodHours).toBe(3);
			expect(pnaStation!.reading?.observedAt).toBe("2026-12-13T21:00:00.000Z");
		});

		it("T1-FA1-05: parses DMH vermas_convencional.php php_vars and indexconvencional.php accurately", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion");
			const ita = snapshot.stations.find((s) => s.id === "dmh-ita-enramada");
			const villeta = snapshot.stations.find((s) => s.id === "dmh-villeta");
			const concepcion = snapshot.stations.find(
				(s) => s.id === "dmh-concepcion",
			);

			expect(asuncion?.reading?.levelMeters).toBeCloseTo(6.63, 2);
			expect(ita?.reading?.levelMeters).toBeCloseTo(6.96, 2);
			expect(villeta?.reading?.levelMeters).toBeCloseTo(6.74, 2);
			expect(concepcion?.reading?.levelMeters).toBeCloseTo(7.54, 2);
		});
	});

	describe("FA2: Cross-Agency Normalization", () => {
		it("T1-FA2-01: normalizes DMH cm daily variations (+25 cm, +53 cm, +16 cm) to meters while preserving INA m readings", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion");
			const ita = snapshot.stations.find((s) => s.id === "dmh-ita-enramada");
			const villeta = snapshot.stations.find((s) => s.id === "dmh-villeta");
			const pilcomayoSat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			);

			expect(asuncion?.reading?.dailyDeltaMeters).toBeCloseTo(0.25, 3);
			expect(ita?.reading?.dailyDeltaMeters).toBeCloseTo(0.53, 3);
			expect(villeta?.reading?.dailyDeltaMeters).toBeCloseTo(0.16, 3);
			expect(pilcomayoSat?.reading?.rawUnit).toBe("m");
			expect(pilcomayoSat?.reading?.levelMeters).toBeCloseTo(7.19, 2);
		});

		it("T1-FA2-02: normalizes INA, DMH (America/Asuncion), and PNA (ART) timestamps to ISO-8601 UTC with timePrecision", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					55: { status: 500, body: { error: "fail" } },
				},
				pnaAlturas: {
					status: 200,
					body: buildPnaAlturasHtml("numeric", "6.91"),
					contentType: "text/html; charset=utf-8",
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			for (const station of snapshot.stations) {
				if (station.reading) {
					expect(station.reading.observedAt.endsWith("Z")).toBe(true);
					expect(station.reading.fetchedAt.endsWith("Z")).toBe(true);
				}
			}

			const dmhStation = snapshot.stations.find((s) => s.id === "dmh-asuncion");
			const inaStation = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			);
			const pnaStation = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-pna",
			);
			expect(dmhStation?.reading?.timePrecision).toBe("day");
			expect(inaStation?.reading?.timePrecision).toBe("instant");
			expect(pnaStation?.reading?.timePrecision).toBe("instant");
			expect(pnaStation?.reading?.observedAt).toBe("2026-12-13T21:00:00.000Z");
		});

		it("T1-FA2-03: preserves distinct scaleSystem and station-specific thresholds across agencies", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const sat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			);
			const pna = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-pna",
			);
			const dmh = snapshot.stations.find((s) => s.id === "dmh-asuncion");

			expect(sat?.scaleSystem).toBe("INA_RHN_SAT_ZERO");
			expect(sat?.reading?.alertLevelMeters).toBe(7.11);
			expect(pna?.scaleSystem).toBe("PNA_PORT_ZERO");
			expect(pna?.reading?.alertLevelMeters).toBe(5.35);
			expect(dmh?.scaleSystem).toBe("DMH_ANNP_ZERO");
			expect(dmh?.reading?.alertLevelMeters).toBe(4.5);
		});

		it("T1-FA2-04: classifies floodStatus (low, normal, alert, evacuation, unknown) and alertMarginMeters", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					6951: {
						status: 200,
						body: buildInaSeriesPayload(6951, [
							{ id: 1, timestart: "2026-12-13T19:00:00.000Z", valor: 1.2 },
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const formosa = snapshot.stations.find((s) => s.id === "ina-formosa-sat");
			const villeta = snapshot.stations.find((s) => s.id === "dmh-villeta");
			const sat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			);
			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion");
			const guemes = snapshot.stations.find((s) => s.id === "ina-villa-guemes");

			expect(formosa?.reading?.floodStatus).toBe("low");
			expect(sat?.reading?.floodStatus).toBe("alert");
			expect(sat?.reading?.alertMarginMeters).toBeCloseTo(0.08, 2);
			expect(villeta?.reading?.floodStatus).toBe("alert");
			expect(asuncion?.reading?.floodStatus).toBe("evacuation");
			expect(guemes?.reading?.floodStatus).toBe("unknown");
			expect(guemes?.reading?.alertMarginMeters).toBeNull();
		});

		it("T1-FA2-05: correlates dmh-remanso explicitly via dmh-asuncion with proxy metadata", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion");
			const remanso = snapshot.stations.find((s) => s.id === "dmh-remanso");

			expect(remanso).toBeDefined();
			expect(remanso!.isProxied).toBe(true);
			expect(remanso!.proxySourceStationId).toBe("dmh-asuncion");
			expect(remanso!.proxyNote).toBeTruthy();
			expect(remanso!.reading?.levelMeters).toBe(asuncion?.reading?.levelMeters);
			expect(remanso!.reading?.floodStatus).toBe(asuncion?.reading?.floodStatus);
			expect(remanso!.reading?.observedAt).toBe(asuncion?.reading?.observedAt);
		});
	});

	describe("FA3: Upstream 1-Week Trend Engine", () => {
		it("T1-FA3-01: enforces strictly at most 1 upstream trend station per river (Misión La Paz & Concepción)", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			expect(snapshot.upstreamTrends).toHaveLength(2);
			const pilcomayoTrends = snapshot.upstreamTrends.filter(
				(t) => t.river === "pilcomayo",
			);
			const paraguayTrends = snapshot.upstreamTrends.filter(
				(t) => t.river === "paraguay",
			);
			expect(pilcomayoTrends).toHaveLength(1);
			expect(paraguayTrends).toHaveLength(1);
			expect(pilcomayoTrends[0].stationId).toBe("ina-mision-la-paz");
			expect(paraguayTrends[0].stationId).toBe("dmh-concepcion");
			expect(pilcomayoTrends[0].rangeDays).toBe(UPSTREAM_TREND_RANGE_DAYS);
			expect(paraguayTrends[0].rangeDays).toBe(UPSTREAM_TREND_RANGE_DAYS);

			const upstreamStations = snapshot.stations.filter(
				(s) => s.role === "upstream",
			);
			expect(upstreamStations.map((s) => s.id).sort()).toEqual([
				"dmh-concepcion",
				"ina-mision-la-paz",
			]);
		});

		it("T1-FA3-02: computes Pilcomayo 7-day trend metrics from 4-hourly INA series/32025", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(pilcomayo.points.length).toBeGreaterThanOrEqual(40);
			expect(pilcomayo.earliestLevelMeters).toBeCloseTo(3.88, 2);
			expect(pilcomayo.latestLevelMeters).toBeCloseTo(3.19, 2);
			expect(pilcomayo.deltaMeters).toBeCloseTo(-0.69, 2);
			for (let i = 1; i < pilcomayo.points.length; i++) {
				expect(Date.parse(pilcomayo.points[i].observedAt)).toBeGreaterThan(
					Date.parse(pilcomayo.points[i - 1].observedAt),
				);
			}
		});

		it("T1-FA3-03: computes Paraguay 7-day trend metrics sliced from 15-day DMH Concepción series", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const paraguay = snapshot.upstreamTrends.find(
				(t) => t.river === "paraguay",
			)!;
			expect(paraguay.points).toHaveLength(7);
			expect(paraguay.latestLevelMeters).toBeCloseTo(7.54, 2);
			expect(paraguay.earliestLevelMeters).toBeCloseTo(6.72, 2);
			expect(paraguay.deltaMeters).toBeCloseTo(0.82, 2);
		});

		it("T1-FA3-04: sets trendDirection='rising' and floodRiseApproaching=true on sharp upstream flood rise", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(
							32025,
							buildIna4hObservations(32025, 3.19, 5.85),
						),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(pilcomayo.trendDirection).toBe("rising");
			expect(pilcomayo.deltaMeters).toBeCloseTo(2.66, 2);
			expect(pilcomayo.floodRiseApproaching).toBe(true);
		});

		it("T1-FA3-05: sets floodRiseApproaching=false when upstream river is falling or steady", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(pilcomayo.trendDirection).toBe("falling");
			expect(pilcomayo.floodRiseApproaching).toBe(false);
		});
	});

	describe("FA4: D1 Persistence, Caching & Graceful Failure Recovery", () => {
		it("T1-FA4-01: serves GET /api/hydrometry/snapshot purely from D1 cache with zero outbound HTTP calls", async () => {
			await runWorkerCron();

			const outboundCountBeforeApi = fetchHarness.outboundUrls.length;
			expect(outboundCountBeforeApi).toBeGreaterThan(0);

			fetchHarness.updateConfig({
				failAllExternal: new Error("Network must not be called during GET snapshot"),
			});

			const { snapshot } = await fetchAndValidateSnapshot();
			expect(snapshot.stations).toHaveLength(10);
			expect(fetchHarness.outboundUrls.length).toBe(outboundCountBeforeApi);
		});

		it("T1-FA4-02: persists both current station readings and 7-day trend points in D1", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const nonNullReadings = snapshot.stations.filter(
				(s) => s.reading !== null,
			);
			expect(nonNullReadings).toHaveLength(10);
			expect(snapshot.upstreamTrends[0].points.length).toBeGreaterThan(0);
			expect(snapshot.upstreamTrends[1].points.length).toBeGreaterThan(0);
		});

		it("T1-FA4-03: preserves cached DMH readings as stale with lastError when DMH fails on a later sync", async () => {
			await runWorkerCron();
			const baseline = (await fetchAndValidateSnapshot()).snapshot;
			const baseParaguayTrend = baseline.upstreamTrends.find(
				(t) => t.river === "paraguay",
			)!;

			vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
			fetchHarness.updateConfig({
				dmhVermas: {
					"2000086218": { status: 503, body: "DMH unavailable" },
					"2000086219": { status: 503, body: "DMH unavailable" },
					"2000086211": { status: 503, body: "DMH unavailable" },
					"2000086134": { status: 503, body: "DMH unavailable" },
				},
				dmhIndexConvencional: { status: 503, body: "DMH unavailable" },
			});
			await runWorkerCron();

			const { snapshot } = await fetchAndValidateSnapshot();
			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
			const remanso = snapshot.stations.find((s) => s.id === "dmh-remanso")!;
			const pilcomayoSat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			)!;
			const paraguayTrend = snapshot.upstreamTrends.find(
				(t) => t.river === "paraguay",
			)!;

			expect(asuncion.reading?.levelMeters).toBeCloseTo(6.63, 2);
			expect(["stale", "error"]).toContain(asuncion.syncStatus);
			expect(asuncion.lastError).toBeTruthy();
			expect(remanso.reading?.levelMeters).toBeCloseTo(6.63, 2);
			expect(pilcomayoSat.syncStatus).toBe("ok");
			expect(paraguayTrend.latestLevelMeters).toBe(
				baseParaguayTrend.latestLevelMeters,
			);
			expect(paraguayTrend.points.length).toBeGreaterThan(0);
			expect(paraguayTrend.points).toEqual(baseParaguayTrend.points);
		});

		it("T1-FA4-04: isolates single-station failures inside INA while healthy INA stations update", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					6950: { status: 500, body: { error: "Upstream 500" } },
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const sat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			)!;
			const formosa = snapshot.stations.find(
				(s) => s.id === "ina-formosa-sat",
			)!;
			expect(sat.syncStatus).toBe("error");
			expect(sat.lastError).toBeTruthy();
			expect(formosa.syncStatus).toBe("ok");
			expect(formosa.reading?.levelMeters).toBeCloseTo(7.22, 2);
		});

		it("T1-FA4-05: tracks lastSyncAt and lastSuccessfulSyncAt across successful and failed sync cycles", async () => {
			await runWorkerCron();
			const first = (await fetchAndValidateSnapshot()).snapshot;
			expect(first.lastSyncAt).not.toBeNull();
			expect(first.lastSuccessfulSyncAt).toBe(first.lastSyncAt);

			vi.setSystemTime(new Date("2026-12-13T21:05:00.000Z"));
			fetchHarness.updateConfig({
				failAllExternal: { status: 503, body: "All agencies offline" },
			});
			await runWorkerCron();

			const second = (await fetchAndValidateSnapshot()).snapshot;
			expect(second.lastSyncAt).not.toBeNull();
			expect(Date.parse(second.lastSyncAt!)).toBeGreaterThan(
				Date.parse(first.lastSyncAt!),
			);
			expect(second.lastSuccessfulSyncAt).toBe(first.lastSuccessfulSyncAt);
		});
	});

	describe("FA5: Periodic Cron Job (scheduled) & Idempotent Refresh", () => {
		it("T1-FA5-01: executes Worker scheduled() handler cleanly via ctx.waitUntil", async () => {
			await runWorkerCron("* * * * *");
			const { snapshot } = await fetchAndValidateSnapshot();
			expect(snapshot.lastSuccessfulSyncAt).not.toBeNull();
		});

		it("T1-FA5-02: executing scheduled() 3 consecutive times with identical payloads is idempotent", async () => {
			await runWorkerCron();
			const first = (await fetchAndValidateSnapshot()).snapshot;
			const firstPointCounts = first.upstreamTrends.map((t) => t.points.length);

			vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
			await runWorkerCron();
			vi.setSystemTime(new Date("2026-12-13T21:05:00.000Z"));
			await runWorkerCron();

			const third = (await fetchAndValidateSnapshot()).snapshot;
			expect(third.stations).toHaveLength(first.stations.length);
			expect(third.upstreamTrends.map((t) => t.points.length)).toEqual(
				firstPointCounts,
			);
			for (const trend of third.upstreamTrends) {
				const uniqueTimestamps = new Set(
					trend.points.map((p) => p.observedAt),
				);
				expect(uniqueTimestamps.size).toBe(trend.points.length);
			}
		});

		it("T1-FA5-03: incremental cron cycle advances reading levelMeters and observedAt on newer data", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					6950: {
						status: 200,
						body: buildInaSeriesPayload(6950, [
							{
								id: 30091200002,
								timestart: "2026-12-13T15:00:00.000Z",
								valor: 7.14,
							},
						]),
					},
				},
			});
			await runWorkerCron();
			const cycle1 = (await fetchAndValidateSnapshot()).snapshot;
			expect(
				cycle1.stations.find((s) => s.id === "ina-puerto-pilcomayo-sat")
					?.reading?.levelMeters,
			).toBeCloseTo(7.14, 2);

			vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
			fetchHarness.updateConfig({
				inaSeries: {
					6950: {
						status: 200,
						body: buildInaSeriesPayload(6950, [
							{
								id: 30091200002,
								timestart: "2026-12-13T15:00:00.000Z",
								valor: 7.14,
							},
							{
								id: 30092300003,
								timestart: "2026-12-13T19:00:00.000Z",
								valor: 7.19,
							},
						]),
					},
				},
			});
			await runWorkerCron();
			const cycle2 = (await fetchAndValidateSnapshot()).snapshot;
			const sat = cycle2.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			)!;
			expect(sat.reading?.levelMeters).toBeCloseTo(7.19, 2);
			expect(sat.reading?.observedAt).toBe("2026-12-13T19:00:00.000Z");
		});

		it("T1-FA5-04: rolling 7-day retention prunes points older than 7 days from latest observation", async () => {
			// Inject 10 days of INA observations (61 points) and 15 days of DMH observations
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(
							32025,
							buildIna4hObservations(
								32025,
								4.2,
								3.19,
								"2026-12-03T19:00:00.000Z",
								61,
							),
						),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			const paraguay = snapshot.upstreamTrends.find(
				(t) => t.river === "paraguay",
			)!;
			expect(pilcomayo.points.length).toBeGreaterThan(0);
			expect(pilcomayo.points.length).toBeLessThan(61);
			expect(paraguay.points.length).toBeGreaterThan(0);
			expect(paraguay.points.length).toBeLessThanOrEqual(8);
			for (const trend of snapshot.upstreamTrends) {
				expect(trend.points.length).toBeGreaterThan(0);
				const latestMs = Date.parse(
					trend.points[trend.points.length - 1].observedAt,
				);
				const oldestMs = Date.parse(trend.points[0].observedAt);
				expect(latestMs - oldestMs).toBeLessThanOrEqual(sevenDaysMs);
			}
		});

		it("T1-FA5-05: sets valid generatedAt and sync timestamps on snapshot response after cron", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			expect(Date.parse(snapshot.generatedAt)).not.toBeNaN();
			expect(Date.parse(snapshot.lastSyncAt!)).not.toBeNaN();
			expect(Date.parse(snapshot.lastSuccessfulSyncAt!)).not.toBeNaN();
		});
	});

	describe("FA8: Scope Exclusion — No Historical or Filtered Data Access (Worker API)", () => {
		it("T1-FA8-01: ignores or rejects filter/date query params on GET /api/hydrometry/snapshot", async () => {
			await runWorkerCron();
			const baseline = (await fetchAndValidateSnapshot()).snapshot;

			const res = await requestWorkerApi(
				"/api/hydrometry/snapshot?river=pilcomayo&country=AR&from=2026-12-01&to=2026-12-05",
			);
			expect([200, 400]).toContain(res.status);
			if (res.status === 200) {
				const parsed = hydrometrySnapshotResponseSchema.parse(await res.json());
				expectSnapshotDataMatches(parsed, baseline);
			}
		});

		it("T1-FA8-02: returns 404 Not Found JSON for non-existent historical and filtered endpoints", async () => {
			const paths = [
				"/api/hydrometry/history",
				"/api/hydrometry/stations?river=pilcomayo",
				"/api/hydrometry/stations/dmh-asuncion/history",
				"/api/hydrometry/trends?days=30",
			];
			for (const path of paths) {
				const res = await requestWorkerApi(path);
				expect(res.status, `Expected 404 for ${path}`).toBe(404);
				const json = await res.json();
				expect(apiErrorResponseSchema.safeParse(json).success).toBe(true);
			}
		});
	});
});

describe("Worker Hydrometry E2E — Tier 2 (Boundary & Corner Cases)", () => {
	let fetchHarness: AgencyFetchHarness;

	beforeEach(async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date("2026-12-13T19:05:00.000Z"));
		await applyTestMigrations();
		fetchHarness = installAgencyFetchMock();
	});

	afterEach(() => {
		fetchHarness.restore();
		vi.useRealTimers();
	});

	describe("FA1 Boundaries: Upstream Sentinels, HTTP 404/400 & Malformed Payloads", () => {
		it("T2-FA1-01: handles INA 404 NotFoundError and 400 query error on specific series without failing others", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					6950: { status: 404, body: INA_NOT_FOUND_BODY },
					32025: { status: 400, body: INA_QUERY_ERROR_BODY },
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const sat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			)!;
			const mlp = snapshot.stations.find((s) => s.id === "ina-mision-la-paz")!;
			const formosa = snapshot.stations.find(
				(s) => s.id === "ina-formosa-sat",
			)!;

			expect(sat.syncStatus).toBe("error");
			expect(mlp.syncStatus).toBe("error");
			expect(formosa.syncStatus).toBe("ok");
			expect(formosa.reading?.levelMeters).toBeCloseTo(7.22, 2);
		});

		it("T2-FA1-02: handles DMH empty php_vars (categories:[], data:[]) gracefully", async () => {
			fetchHarness.updateConfig({
				dmhVermas: {
					"2000086134": {
						status: 200,
						body: buildDmhVermasHtml("INVALID"),
						contentType: "text/html; charset=utf-8",
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const concepcion = snapshot.stations.find(
				(s) => s.id === "dmh-concepcion",
			)!;
			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
			expect(concepcion.syncStatus).toBe("error");
			expect(concepcion.reading).toBeNull();
			expect(asuncion.syncStatus).toBe("ok");
		});

		it("T2-FA1-03: handles PNA 'S/E' sentinel when INA series/55 fails without producing NaN", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					55: { status: 500, body: { error: "INA error" } },
				},
				pnaAlturas: {
					status: 200,
					body: buildPnaAlturasHtml("se"),
					contentType: "text/html; charset=utf-8",
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pnaStation = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-pna",
			)!;
			expect(pnaStation.reading).toBeNull();
			expect(pnaStation.syncStatus).toBe("error");
			expect(pnaStation.lastError).toBeTruthy();
		});

		it("T2-FA1-04: ignores DMH 'MANTENIMIENTO' and 'S/D cm' sentinels in indexconvencional.php without NaN", async () => {
			fetchHarness.updateConfig({
				dmhIndexConvencional: {
					status: 200,
					body: buildDmhIndexConvencionalHtml([
						{
							localidad: "Asunción",
							fecha: "13-12-2026",
							nivelText: "6.63 m",
							variacionText: "S/D cm",
							code: "2000086218",
						},
						{
							localidad: "Itá Enramada",
							fecha: "13-12-2026",
							nivelText: "MANTENIMIENTO",
							variacionText: "S/D cm",
							code: "2000086219",
						},
					]),
					contentType: "text/html; charset=utf-8",
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
			const ita = snapshot.stations.find((s) => s.id === "dmh-ita-enramada")!;
			expect(asuncion.reading).not.toBeNull();
			expect(asuncion.reading!.levelMeters).toBeCloseTo(6.63, 2);
			expect(ita.reading).not.toBeNull();
			expect(ita.reading!.levelMeters).toBeCloseTo(6.96, 2);

			for (const station of snapshot.stations) {
				if (station.reading) {
					expect(Number.isFinite(station.reading.levelMeters)).toBe(true);
					if (station.reading.dailyDeltaMeters !== null) {
						expect(Number.isFinite(station.reading.dailyDeltaMeters)).toBe(
							true,
						);
					}
				}
			}
		});

		it("T2-FA1-05: isolates malformed HTML (502 Bad Gateway) and truncated JSON without corrupting other stations", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					6950: {
						status: 200,
						body: '{"tipo":"puntual","observaciones":',
						contentType: "application/json",
					},
				},
				dmhVermas: {
					"2000086211": {
						status: 200,
						body: "<html><body>502 Bad Gateway</body></html>",
						contentType: "text/html",
					},
				},
				dmhIndexConvencional: {
					status: 200,
					body: buildDmhIndexConvencionalHtml([
						{
							localidad: "Asunción",
							fecha: "13-12-2026",
							nivelText: "6.63 m",
							variacionText: "+25 cm",
							code: "2000086218",
						},
						{
							localidad: "Itá Enramada",
							fecha: "13-12-2026",
							nivelText: "6.96 m",
							variacionText: "+53 cm",
							code: "2000086219",
						},
						{
							localidad: "Villeta",
							fecha: "13-12-2026",
							nivelText: "MANTENIMIENTO",
							variacionText: "S/D cm",
							code: "2000086211",
						},
						{
							localidad: "Concepción",
							fecha: "13-12-2026",
							nivelText: "7.54 m",
							variacionText: "+12 cm",
							code: "2000086134",
						},
					]),
					contentType: "text/html; charset=utf-8",
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			expect(
				snapshot.stations.find((s) => s.id === "ina-puerto-pilcomayo-sat")
					?.syncStatus,
			).toBe("error");
			expect(
				snapshot.stations.find((s) => s.id === "dmh-villeta")?.syncStatus,
			).toBe("error");
			expect(
				snapshot.stations.find((s) => s.id === "dmh-asuncion")?.syncStatus,
			).toBe("ok");
			expect(
				snapshot.stations.find((s) => s.id === "ina-formosa-sat")?.syncStatus,
			).toBe("ok");
		});
	});

	describe("FA2 Boundaries: Distinct Datums, Negative Anomalies, Nulls & Exact Thresholds", () => {
		it("T2-FA2-01: keeps distinct gauge zeros separate at Puerto Pilcomayo (6950 alert vs 55 evacuation)", async () => {
			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const sat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			)!;
			const pna = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-pna",
			)!;

			expect(sat.scaleSystem).toBe("INA_RHN_SAT_ZERO");
			expect(pna.scaleSystem).toBe("PNA_PORT_ZERO");
			expect(sat.reading?.levelMeters).toBeCloseTo(7.19, 2);
			expect(sat.reading?.floodStatus).toBe("alert");
			expect(sat.reading?.alertMarginMeters).toBeCloseTo(0.08, 2);
			expect(pna.reading?.levelMeters).toBeCloseTo(6.86, 2);
			expect(pna.reading?.floodStatus).toBe("evacuation");
			expect(pna.reading?.alertMarginMeters).toBeCloseTo(1.51, 2);
		});

		it("T2-FA2-02: supports negative hydrometric anomaly (-0.28 m) without clamping to 0", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					33396: {
						status: 200,
						body: buildInaSeriesPayload(33396, [
							{ id: 1, timestart: "2026-12-13T19:00:00.000Z", valor: -0.28 },
						]),
					},
					6951: {
						status: 200,
						body: buildInaSeriesPayload(6951, [
							{ id: 2, timestart: "2026-12-13T19:00:00.000Z", valor: -0.28 },
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const guemes = snapshot.stations.find((s) => s.id === "ina-villa-guemes")!;
			const formosa = snapshot.stations.find(
				(s) => s.id === "ina-formosa-sat",
			)!;
			expect(guemes.reading?.levelMeters).toBeCloseTo(-0.28, 2);
			expect(guemes.reading?.rawValue).toBeCloseTo(-0.28, 2);
			expect(formosa.reading?.levelMeters).toBeCloseTo(-0.28, 2);
			expect(formosa.reading?.floodStatus).toBe("low");
		});

		it("T2-FA2-03: skips trailing valor=null entries and selects latest non-null numeric reading", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(32025, [
							{ id: 100, timestart: "2026-12-12T15:00:00.000Z", valor: 5.4 },
							{ id: 101, timestart: "2026-12-13T15:00:00.000Z", valor: 5.62 },
							{
								id: null,
								timestart: "2026-12-13T19:00:00.000Z",
								timeupdate: null,
								valor: null,
							},
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const mlp = snapshot.stations.find((s) => s.id === "ina-mision-la-paz")!;
			const trend = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(mlp.syncStatus).toBe("ok");
			expect(mlp.reading?.levelMeters).toBeCloseTo(5.62, 2);
			expect(mlp.reading?.observedAt).toBe("2026-12-13T15:00:00.000Z");
			expect(trend.latestLevelMeters).toBeCloseTo(5.62, 2);
			expect(trend.points.every((p) => Number.isFinite(p.levelMeters))).toBe(
				true,
			);
		});

		it("T2-FA2-04: converts DMH cm deltas (+0 cm, -16 cm, +53 cm) cleanly without floating-point drift", async () => {
			fetchHarness.updateConfig({
				dmhIndexConvencional: {
					status: 200,
					body: buildDmhIndexConvencionalHtml([
						{
							localidad: "Asunción",
							fecha: "13-12-2026",
							nivelText: "6.63 m",
							variacionText: "+0 cm",
							code: "2000086218",
						},
						{
							localidad: "Itá Enramada",
							fecha: "13-12-2026",
							nivelText: "6.96 m",
							variacionText: "+53 cm",
							code: "2000086219",
						},
						{
							localidad: "Villeta",
							fecha: "13-12-2026",
							nivelText: "6.74 m",
							variacionText: "-16 cm",
							code: "2000086211",
						},
					]),
					contentType: "text/html; charset=utf-8",
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
			const ita = snapshot.stations.find((s) => s.id === "dmh-ita-enramada")!;
			const villeta = snapshot.stations.find((s) => s.id === "dmh-villeta")!;

			expect(asuncion.reading?.dailyDeltaMeters).toBe(0);
			expect(
				Math.abs((ita.reading?.dailyDeltaMeters ?? 99) - 0.53),
			).toBeLessThan(1e-6);
			expect(
				Math.abs((villeta.reading?.dailyDeltaMeters ?? 99) - -0.16),
			).toBeLessThan(1e-6);
		});

		it("T2-FA2-05: classifies exact inclusive threshold boundaries (evacuation, alert, low)", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					6950: {
						status: 200,
						body: buildInaSeriesPayload(6950, [
							{ id: 1, timestart: "2026-12-13T19:00:00.000Z", valor: 7.76 },
						]),
					},
					55: {
						status: 200,
						body: buildInaSeriesPayload(55, [
							{ id: 2, timestart: "2026-12-13T03:00:00.000Z", valor: 5.35 },
						]),
					},
					6951: {
						status: 200,
						body: buildInaSeriesPayload(6951, [
							{ id: 3, timestart: "2026-12-13T19:00:00.000Z", valor: 1.6 },
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const sat = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-sat",
			)!;
			const pna = snapshot.stations.find(
				(s) => s.id === "ina-puerto-pilcomayo-pna",
			)!;
			const formosa = snapshot.stations.find(
				(s) => s.id === "ina-formosa-sat",
			)!;

			expect(sat.reading?.floodStatus).toBe("evacuation");
			expect(pna.reading?.floodStatus).toBe("alert");
			expect(pna.reading?.alertMarginMeters).toBe(0);
			expect(formosa.reading?.floodStatus).toBe("low");
		});
	});

	describe("FA3 Boundaries: Skipped Days, Deadband, Out-of-Order & Edge Trends", () => {
		it("T2-FA3-01: filters 7-day upstream trend by actual timestamp window when DMH has skipped days", async () => {
			fetchHarness.updateConfig({
				dmhVermas: {
					"2000086134": {
						status: 200,
						body: buildDmhVermasHtml(
							"2000086134",
							DMH_CONCEPCION_SKIPPED_DAYS_SPEC,
						),
						contentType: "text/html; charset=utf-8",
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const paraguay = snapshot.upstreamTrends.find(
				(t) => t.river === "paraguay",
			)!;
			// In DMH_CONCEPCION_SKIPPED_DAYS_SPEC, dates within 7d are 07-12 (6.72), 08-12 (6.88), 10-12 (7.02), 12-12 (7.42), 13-12 (7.54)
			expect(paraguay.points).toHaveLength(5);
			expect(paraguay.earliestLevelMeters).toBeCloseTo(6.72, 2);
			expect(paraguay.latestLevelMeters).toBeCloseTo(7.54, 2);
			expect(paraguay.deltaMeters).toBeCloseTo(0.82, 2);
		});

		it("T2-FA3-02: enforces ±0.05 m deadband boundary for steady vs rising vs falling trends", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(32025, [
							{ id: 1, timestart: "2026-12-07T19:00:00.000Z", valor: 3.0 },
							{ id: 2, timestart: "2026-12-13T19:00:00.000Z", valor: 3.049 },
						]),
					},
				},
				dmhVermas: {
					"2000086134": {
						status: 200,
						body: buildDmhVermasHtml("2000086134", {
							categories: ["07-12-2026", "13-12-2026"],
							data: [4.0, 4.05],
						}),
						contentType: "text/html; charset=utf-8",
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			const paraguay = snapshot.upstreamTrends.find(
				(t) => t.river === "paraguay",
			)!;
			expect(pilcomayo.trendDirection).toBe("steady");
			expect(pilcomayo.floodRiseApproaching).toBe(false);
			expect(paraguay.trendDirection).toBe("rising");
		});

		it("T2-FA3-03: handles out-of-order observations and sorts trend points ascending by observedAt", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(32025, [
							{ id: 3, timestart: "2026-12-13T19:00:00.000Z", valor: 4.5 },
							{ id: 1, timestart: "2026-12-07T19:00:00.000Z", valor: 3.1 },
							{ id: 2, timestart: "2026-12-10T19:00:00.000Z", valor: 3.8 },
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const mlp = snapshot.stations.find((s) => s.id === "ina-mision-la-paz")!;
			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(mlp.reading?.levelMeters).toBeCloseTo(4.5, 2);
			expect(mlp.reading?.observedAt).toBe("2026-12-13T19:00:00.000Z");
			expect(pilcomayo.points.map((p) => p.levelMeters)).toEqual([3.1, 3.8, 4.5]);
		});

		it("T2-FA3-04: handles single-point upstream series cleanly without NaN or floodRiseApproaching", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(32025, [
							{ id: 1, timestart: "2026-12-13T19:00:00.000Z", valor: 3.4 },
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(pilcomayo.points).toHaveLength(1);
			expect(pilcomayo.latestLevelMeters).toBeCloseTo(3.4, 2);
			expect(pilcomayo.floodRiseApproaching).toBe(false);
		});

		it("T2-FA3-05: handles upstream series with only null observations cleanly", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(32025, [
							{
								id: null,
								timestart: "2026-12-13T19:00:00.000Z",
								timeupdate: null,
								valor: null,
							},
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(pilcomayo.points).toHaveLength(0);
			expect(pilcomayo.latestLevelMeters).toBeNull();
			expect(pilcomayo.floodRiseApproaching).toBe(false);
		});
	});

	describe("FA4 Boundaries: Cold Start, Timeout Preservation & Recovery", () => {
		it("T2-FA4-01: returns valid pending snapshot on cold empty D1 before any scheduled() run", async () => {
			const { snapshot } = await fetchAndValidateSnapshot();

			expect(snapshot.lastSyncAt).toBeNull();
			expect(snapshot.lastSuccessfulSyncAt).toBeNull();
			expect(snapshot.stations).toHaveLength(10);
			for (const station of snapshot.stations) {
				expect(station.reading).toBeNull();
				expect(station.syncStatus).toBe("pending");
			}
			expect(snapshot.upstreamTrends.length).toBeLessThanOrEqual(2);
			for (const trend of snapshot.upstreamTrends) {
				expect(trend.latestLevelMeters).toBeNull();
				expect(trend.points).toHaveLength(0);
			}
		});

		it("T2-FA4-02: preserves cached Asunción & Remanso readings when DMH throws AbortError timeout", async () => {
			await runWorkerCron();

			vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
			fetchHarness.updateConfig({
				dmhVermas: {
					"2000086218": {
						throwError: new DOMException("The operation was aborted", "AbortError"),
					},
					"2000086219": {
						throwError: new DOMException("The operation was aborted", "AbortError"),
					},
					"2000086211": {
						throwError: new DOMException("The operation was aborted", "AbortError"),
					},
					"2000086134": {
						throwError: new DOMException("The operation was aborted", "AbortError"),
					},
				},
				dmhIndexConvencional: {
					throwError: new DOMException("The operation was aborted", "AbortError"),
				},
			});
			await runWorkerCron();

			const { snapshot } = await fetchAndValidateSnapshot();
			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
			const remanso = snapshot.stations.find((s) => s.id === "dmh-remanso")!;
			expect(asuncion.reading?.levelMeters).toBeCloseTo(6.63, 2);
			expect(remanso.reading?.levelMeters).toBeCloseTo(6.63, 2);
			expect(["stale", "error"]).toContain(asuncion.syncStatus);
			expect(asuncion.lastError).toBeTruthy();
		});

		it("T2-FA4-03: preserves all 10 cached readings during total simultaneous agency outage", async () => {
			await runWorkerCron();
			const baseline = (await fetchAndValidateSnapshot()).snapshot;

			vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
			fetchHarness.updateConfig({
				failAllExternal: { status: 503, body: "Service Unavailable" },
			});
			await runWorkerCron();

			const afterOutage = (await fetchAndValidateSnapshot()).snapshot;
			expect(afterOutage.lastSuccessfulSyncAt).toBe(
				baseline.lastSuccessfulSyncAt,
			);
			expect(Date.parse(afterOutage.lastSyncAt!)).toBeGreaterThan(
				Date.parse(baseline.lastSyncAt!),
			);
			for (const station of afterOutage.stations) {
				const prev = baseline.stations.find((s) => s.id === station.id)!;
				expect(station.reading?.levelMeters).toBe(prev.reading?.levelMeters);
			}
			expect(afterOutage.upstreamTrends).toHaveLength(
				baseline.upstreamTrends.length,
			);
			for (const trend of afterOutage.upstreamTrends) {
				const prevTrend = baseline.upstreamTrends.find(
					(t) => t.river === trend.river,
				)!;
				expect(trend.latestLevelMeters).toBe(prevTrend.latestLevelMeters);
				expect(trend.points.length).toBeGreaterThan(0);
				expect(trend.points).toEqual(prevTrend.points);
			}
		});

		it("T2-FA4-04: records syncStatus='error' and reading=null on cold-start total agency outage", async () => {
			fetchHarness.updateConfig({
				failAllExternal: new TypeError("fetch failed"),
			});
			await runWorkerCron();

			const { snapshot } = await fetchAndValidateSnapshot();
			expect(snapshot.lastSyncAt).not.toBeNull();
			expect(snapshot.lastSuccessfulSyncAt).toBeNull();
			for (const station of snapshot.stations) {
				expect(station.reading).toBeNull();
				expect(station.syncStatus).toBe("error");
				expect(station.lastError).toBeTruthy();
			}
		});

		it("T2-FA4-05: clears lastError and restores syncStatus='ok' when upstream agencies recover", async () => {
			fetchHarness.updateConfig({
				failAllExternal: { status: 503, body: "Unavailable" },
			});
			await runWorkerCron();

			// Concepción runs on a 2h cadence, so recovery is only due at 21:05;
			// INA 55 also publishes fresh at 19:00 so the PNA fallback stays within 18h.
			vi.setSystemTime(new Date("2026-12-13T21:05:00.000Z"));
			fetchHarness.updateConfig({
				inaSeries: {
					55: {
						status: 200,
						body: buildInaSeriesPayload(55, [
							{ id: 1, timestart: "2026-12-13T19:00:00.000Z", valor: 6.86 },
						]),
					},
				},
			});
			await runWorkerCron();

			const { snapshot } = await fetchAndValidateSnapshot();
			expect(snapshot.lastSuccessfulSyncAt).toBe(snapshot.lastSyncAt);
			for (const station of snapshot.stations) {
				expect(station.syncStatus).toBe("ok");
				expect(station.lastError).toBeNull();
				expect(station.reading).not.toBeNull();
			}
		});
	});

	describe("FA5 Boundaries: Cron Overlap, Clock Jump & Duplicate Timestamps", () => {
		it("T2-FA5-01: deduplicates duplicate observedAt timestamps within a single INA response", async () => {
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(32025, [
							{ id: 1, timestart: "2026-12-10T15:00:00.000Z", valor: 3.5 },
							{ id: 2, timestart: "2026-12-10T15:00:00.000Z", valor: 3.55 },
							{ id: 3, timestart: "2026-12-13T19:00:00.000Z", valor: 3.9 },
						]),
					},
				},
			});

			await runWorkerCron();
			const { snapshot } = await fetchAndValidateSnapshot();

			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			expect(pilcomayo.points).toHaveLength(2);
		});

		it("T2-FA5-02: 10-day clock advance prunes trend points outside the new 7-day rolling window", async () => {
			await runWorkerCron();

			vi.setSystemTime(new Date("2026-12-23T19:05:00.000Z"));
			fetchHarness.updateConfig({
				inaSeries: {
					32025: {
						status: 200,
						body: buildInaSeriesPayload(
							32025,
							buildIna4hObservations(
								32025,
								4.1,
								4.8,
								"2026-12-16T19:00:00.000Z",
								43,
							),
						),
					},
				},
			});
			await runWorkerCron();

			const { snapshot } = await fetchAndValidateSnapshot();
			const pilcomayo = snapshot.upstreamTrends.find(
				(t) => t.river === "pilcomayo",
			)!;
			const cutoffMs = Date.parse("2026-12-16T19:00:00.000Z");
			expect(
				pilcomayo.points.every((p) => Date.parse(p.observedAt) >= cutoffMs),
			).toBe(true);
		});

		it("T2-FA5-03: handles rapid back-to-back scheduled() executions idempotently", async () => {
			await runWorkerCron();
			await runWorkerCron();

			const { snapshot } = await fetchAndValidateSnapshot();
			expect(snapshot.stations).toHaveLength(10);
			expect(snapshot.lastSuccessfulSyncAt).not.toBeNull();
		});

		it("T2-FA5-04: keeps Remanso synchronized atomically with Asunción across updates and outages", async () => {
			await runWorkerCron();

			vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
			fetchHarness.updateConfig({
				dmhVermas: {
					"2000086218": {
						status: 200,
						body: buildDmhVermasHtml("2000086218", {
							categories: ["12-12-2026", "13-12-2026"],
							data: [4.8, 5.2],
						}),
						contentType: "text/html; charset=utf-8",
					},
				},
				dmhIndexConvencional: {
					status: 200,
					body: buildDmhIndexConvencionalHtml([
						{
							localidad: "Asunción",
							fecha: "13-12-2026",
							nivelText: "5.20 m",
							variacionText: "+40 cm",
							code: "2000086218",
						},
					]),
					contentType: "text/html; charset=utf-8",
				},
			});
			await runWorkerCron();

			const { snapshot } = await fetchAndValidateSnapshot();
			const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
			const remanso = snapshot.stations.find((s) => s.id === "dmh-remanso")!;
			expect(remanso.reading?.levelMeters).toBeCloseTo(5.2, 2);
			expect(remanso.reading?.levelMeters).toBe(asuncion.reading?.levelMeters);
			expect(remanso.reading?.floodStatus).toBe(asuncion.reading?.floodStatus);
		});

		it("T2-FA5-05: supports alternative cron expression invocation cleanly", async () => {
			await runWorkerCron("*/30 * * * *");
			const { snapshot } = await fetchAndValidateSnapshot();
			expect(snapshot.stations).toHaveLength(10);
			expect(snapshot.lastSuccessfulSyncAt).not.toBeNull();
		});
	});

	describe("FA8 Boundaries: HTTP Mutation Methods, Query Tampering & Injection (Worker API)", () => {
		it("T2-FA8-01: rejects unsupported HTTP mutation methods on /api/hydrometry/snapshot", async () => {
			for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
				const res = await requestWorkerApi("/api/hydrometry/snapshot", {
					method,
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ river: "pilcomayo" }),
				});
				expect([404, 405], `Unexpected status for ${method}`).toContain(
					res.status,
				);
			}
		});

		it("T2-FA8-02: query parameter tampering never filters stations or selects historical range", async () => {
			await runWorkerCron();
			const baseline = (await fetchAndValidateSnapshot()).snapshot;
			const tamperedQuery =
				"limit=1&offset=5&stationId=dmh-asuncion&status=evacuation&startDate=2026-01-01";
			const res = await requestWorkerApi(
				`/api/hydrometry/snapshot?${tamperedQuery}`,
			);
			expect([200, 400]).toContain(res.status);
			if (res.status === 200) {
				const parsed = hydrometrySnapshotResponseSchema.parse(await res.json());
				expectSnapshotDataMatches(parsed, baseline);
			}
		});

		it("T2-FA8-03: path traversal and SQL injection probes return 404 JSON without 500 stack leakage", async () => {
			const probes = [
				"/api/hydrometry/snapshot/..%2F..",
				"/api/hydrometry/stations/%27%20OR%201%3D1",
				"/api/hydrometry/snapshot/%3B%20DROP%20TABLE%20hydrometry_stations%3B--",
			];
			for (const path of probes) {
				const res = await requestWorkerApi(path);
				expect(res.status, `Expected 404 for ${path}`).toBe(404);
				const json = await res.json();
				expect(apiErrorResponseSchema.safeParse(json).success).toBe(true);
			}
		});
	});
});
