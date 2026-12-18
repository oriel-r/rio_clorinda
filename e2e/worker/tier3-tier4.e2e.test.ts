import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorResponseSchema } from "../harness/contracts";
import {
	buildDmhIndexConvencionalHtml,
	buildDmhVermasHtml,
	buildIna4hObservations,
	buildInaSeriesPayload,
	buildPnaAlturasHtml,
} from "../harness/fixtures";
import {
	type AgencyFetchHarness,
	applyTestMigrations,
	fetchAndValidateSnapshot,
	installAgencyFetchMock,
	requestWorkerApi,
	runWorkerCron,
} from "../harness/worker-driver";

describe("Worker Hydrometry E2E — Tier 3 (Pairwise Combinations)", () => {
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

	it("T3-01-W: Cron -> D1 -> Snapshot API produces full contract-valid 9-station & 2-trend snapshot", async () => {
		await runWorkerCron();
		const { snapshot } = await fetchAndValidateSnapshot();

		expect(snapshot.stations).toHaveLength(9);
		expect(snapshot.upstreamTrends).toHaveLength(2);
		expect(snapshot.stations.every((s) => s.syncStatus === "ok")).toBe(true);
		expect(snapshot.lastSuccessfulSyncAt).toBe(snapshot.lastSyncAt);
	});

	it("T3-02-W: Distinct Puerto Pilcomayo gauge zeros (INA_RHN_SAT_ZERO vs PNA_PORT_ZERO) persist & classify independently", async () => {
		await runWorkerCron();
		const { snapshot } = await fetchAndValidateSnapshot();

		const sat = snapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-sat",
		)!;
		const pna = snapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-pna",
		)!;

		expect(sat.scaleSystem).toBe("INA_RHN_SAT_ZERO");
		expect(sat.reading?.floodStatus).toBe("alert");
		expect(sat.reading?.alertLevelMeters).toBe(7.11);
		expect(sat.reading?.evacuationLevelMeters).toBe(7.76);

		expect(pna.scaleSystem).toBe("PNA_PORT_ZERO");
		expect(pna.reading?.floodStatus).toBe("evacuation");
		expect(pna.reading?.alertLevelMeters).toBe(5.35);
		expect(pna.reading?.evacuationLevelMeters).toBe(6.0);
	});

	it("T3-03-W: DMH Asunción update across cron cycles propagates in D1 & API", async () => {
		fetchHarness.updateConfig({
			dmhVermas: {
				"2000086218": {
					status: 200,
					body: buildDmhVermasHtml("2000086218", {
						categories: ["12-12-2026", "13-12-2026"],
						data: [4.0, 4.2],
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
						nivelText: "4.20 m",
						variacionText: "+20 cm",
						code: "2000086218",
					},
				]),
				contentType: "text/html; charset=utf-8",
			},
		});
		await runWorkerCron();
		const cycle1 = (await fetchAndValidateSnapshot()).snapshot;
		expect(
			cycle1.stations.find((s) => s.id === "dmh-asuncion")?.reading
				?.floodStatus,
		).toBe("normal");

		vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
		fetchHarness.updateConfig({
			dmhVermas: {
				"2000086218": {
					status: 200,
					body: buildDmhVermasHtml("2000086218", {
						categories: ["12-12-2026", "13-12-2026"],
						data: [4.2, 5.6],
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
						nivelText: "5.60 m",
						variacionText: "+140 cm",
						code: "2000086218",
					},
				]),
				contentType: "text/html; charset=utf-8",
			},
		});
		await runWorkerCron();

		const cycle2 = (await fetchAndValidateSnapshot()).snapshot;
		const asuncion = cycle2.stations.find((s) => s.id === "dmh-asuncion")!;
		expect(asuncion.isProxied).toBe(false);
		expect(asuncion.proxySourceStationId).toBeNull();
		expect(asuncion.reading?.levelMeters).toBeCloseTo(5.6, 2);
		expect(asuncion.reading?.floodStatus).toBe("evacuation");
		expect(cycle2.stations.find((s) => s.id === "dmh-remanso")).toBeUndefined();
	});

	it("T3-04-W: Partial agency outage (DMH 503 while INA updates 6950 to 7.30 m) preserves DMH cache alongside fresh INA", async () => {
		await runWorkerCron();

		vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
		fetchHarness.updateConfig({
			inaSeries: {
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 300999, timestart: "2026-12-13T20:00:00.000Z", valor: 7.3 },
					]),
				},
			},
			dmhVermas: {
				"2000086218": { status: 503, body: "Outage" },
				"2000086219": { status: 503, body: "Outage" },
				"2000086211": { status: 503, body: "Outage" },
				"2000086134": { status: 503, body: "Outage" },
			},
			dmhIndexConvencional: { status: 503, body: "Outage" },
		});
		await runWorkerCron();

		const { snapshot } = await fetchAndValidateSnapshot();
		const sat = snapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-sat",
		)!;
		const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
		expect(sat.syncStatus).toBe("ok");
		expect(sat.reading?.levelMeters).toBeCloseTo(7.3, 2);
		expect(["stale", "error"]).toContain(asuncion.syncStatus);
		expect(asuncion.reading?.levelMeters).toBeCloseTo(6.63, 2);
	});

	it("T3-08-W: PNA HTML fallback (6.91 m) transitions smoothly to recovered INA series/55 (6.95 m) across cron cycles", async () => {
		fetchHarness.updateConfig({
			inaSeries: {
				55: { status: 500, body: { error: "INA error" } },
			},
			pnaAlturas: {
				status: 200,
				body: buildPnaAlturasHtml("numeric", "6.91"),
				contentType: "text/html; charset=utf-8",
			},
		});
		await runWorkerCron();
		const cycle1 = (await fetchAndValidateSnapshot()).snapshot;
		expect(
			cycle1.stations.find((s) => s.id === "ina-puerto-pilcomayo-pna")
				?.reading?.levelMeters,
		).toBeCloseTo(6.91, 2);

		vi.setSystemTime(new Date("2026-12-14T04:05:00.000Z"));
		fetchHarness.updateConfig({
			inaSeries: {
				55: {
					status: 200,
					body: buildInaSeriesPayload(55, [
						{ id: 301000, timestart: "2026-12-14T03:00:00.000Z", valor: 6.95 },
					]),
				},
			},
		});
		await runWorkerCron();
		const cycle2 = (await fetchAndValidateSnapshot()).snapshot;
		const pnaStations = cycle2.stations.filter(
			(s) => s.id === "ina-puerto-pilcomayo-pna",
		);
		expect(pnaStations).toHaveLength(1);
		expect(pnaStations[0].syncStatus).toBe("ok");
		expect(pnaStations[0].reading?.levelMeters).toBeCloseTo(6.95, 2);
	});

	it("T3-09-W: 7-day rolling window prunes older points cleanly when clock advances +3 days", async () => {
		await runWorkerCron();

		vi.setSystemTime(new Date("2026-12-16T19:05:00.000Z"));
		fetchHarness.updateConfig({
			dmhVermas: {
				"2000086134": {
					status: 200,
					body: buildDmhVermasHtml("2000086134", {
						categories: [
							"02-12-2026",
							"03-12-2026",
							"04-12-2026",
							"05-12-2026",
							"06-12-2026",
							"07-12-2026",
							"08-12-2026",
							"09-12-2026",
							"10-12-2026",
							"11-12-2026",
							"12-12-2026",
							"13-12-2026",
							"14-12-2026",
							"15-12-2026",
							"16-12-2026",
						],
						data: [
							6.02, 6.15, 6.3, 6.44, 6.58, 6.72, 6.88, 7.02, 7.16, 7.3, 7.42,
							7.54, 7.6, 7.68, 7.75,
						],
					}),
					contentType: "text/html; charset=utf-8",
				},
			},
		});
		await runWorkerCron();

		const { snapshot } = await fetchAndValidateSnapshot();
		const paraguay = snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		)!;
		const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
		const latestMs = Date.parse(
			paraguay.points[paraguay.points.length - 1].observedAt,
		);
		const oldestMs = Date.parse(paraguay.points[0].observedAt);
		expect(latestMs - oldestMs).toBeLessThanOrEqual(sevenDaysMs);
		expect(paraguay.latestLevelMeters).toBeCloseTo(7.75, 2);
	});
});

describe("Worker Hydrometry E2E — Tier 4 (Realistic Flood & Outage Scenarios)", () => {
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

	it("T4-01: Pilcomayo flood wave approaching from Misión La Paz (2.90 -> 6.10 m) while Puerto Pilcomayo stays normal", async () => {
		fetchHarness.updateConfig({
			inaSeries: {
				32025: {
					status: 200,
					body: buildInaSeriesPayload(
						32025,
						buildIna4hObservations(32025, 2.9, 6.1),
					),
				},
				33396: {
					status: 200,
					body: buildInaSeriesPayload(33396, [
						{ id: 1, timestart: "2026-12-12T19:00:00.000Z", valor: 1.23 },
						{ id: 2, timestart: "2026-12-13T19:00:00.000Z", valor: 2.45 },
					]),
				},
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 3, timestart: "2026-12-13T19:00:00.000Z", valor: 6.8 },
					]),
				},
				55: {
					status: 200,
					body: buildInaSeriesPayload(55, [
						{ id: 4, timestart: "2026-12-13T03:00:00.000Z", valor: 5.1 },
					]),
				},
			},
		});

		await runWorkerCron();
		const { snapshot } = await fetchAndValidateSnapshot();

		const pilcomayoTrend = snapshot.upstreamTrends.find(
			(t) => t.river === "pilcomayo",
		)!;
		const sat = snapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-sat",
		)!;
		const pna = snapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-pna",
		)!;

		expect(pilcomayoTrend.latestLevelMeters).toBeCloseTo(6.1, 2);
		expect(pilcomayoTrend.deltaMeters).toBeCloseTo(3.2, 2);
		expect(pilcomayoTrend.trendDirection).toBe("rising");
		expect(pilcomayoTrend.floodRiseApproaching).toBe(true);
		expect(sat.reading?.floodStatus).toBe("normal");
		expect(pna.reading?.floodStatus).toBe("normal");
	});

	it("T4-02: Paraguay basin surge — Concepción rising (6.20 -> 7.54 m), Asunción alert (5.10 m), Villeta/Formosa evacuation", async () => {
		fetchHarness.updateConfig({
			inaSeries: {
				6951: {
					status: 200,
					body: buildInaSeriesPayload(6951, [
						{ id: 1, timestart: "2026-12-13T19:00:00.000Z", valor: 8.45 },
					]),
				},
			},
			dmhIndexConvencional: {
				status: 200,
				body: buildDmhIndexConvencionalHtml([
					{
						localidad: "Asunción",
						fecha: "13-12-2026",
						nivelText: "5.10 m",
						variacionText: "+32 cm",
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
						nivelText: "7.65 m",
						variacionText: "+45 cm",
						code: "2000086211",
					},
					{
						localidad: "Concepción",
						fecha: "13-12-2026",
						nivelText: "7.54 m",
						variacionText: "+22 cm",
						code: "2000086134",
					},
				]),
				contentType: "text/html; charset=utf-8",
			},
			dmhVermas: {
				"2000086218": {
					status: 200,
					body: buildDmhVermasHtml("2000086218", {
						categories: ["12-12-2026", "13-12-2026"],
						data: [4.78, 5.1],
					}),
					contentType: "text/html; charset=utf-8",
				},
				"2000086211": {
					status: 200,
					body: buildDmhVermasHtml("2000086211", {
						categories: ["12-12-2026", "13-12-2026"],
						data: [7.2, 7.65],
					}),
					contentType: "text/html; charset=utf-8",
				},
				"2000086134": {
					status: 200,
					body: buildDmhVermasHtml("2000086134", {
						categories: [
							"07-12-2026",
							"08-12-2026",
							"09-12-2026",
							"10-12-2026",
							"11-12-2026",
							"12-12-2026",
							"13-12-2026",
						],
						data: [6.2, 6.42, 6.65, 6.88, 7.1, 7.32, 7.54],
					}),
					contentType: "text/html; charset=utf-8",
				},
			},
		});

		await runWorkerCron();
		const { snapshot } = await fetchAndValidateSnapshot();

		const paraguayTrend = snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		)!;
		expect(paraguayTrend.deltaMeters).toBeCloseTo(1.34, 2);
		expect(paraguayTrend.trendDirection).toBe("rising");
		expect(paraguayTrend.floodRiseApproaching).toBe(true);

		expect(
			snapshot.stations.find((s) => s.id === "dmh-asuncion")?.reading
				?.floodStatus,
		).toBe("alert");
		expect(
			snapshot.stations.find((s) => s.id === "dmh-remanso"),
		).toBeUndefined();
		expect(
			snapshot.stations.find((s) => s.id === "dmh-villeta")?.reading
				?.floodStatus,
		).toBe("evacuation");
		expect(
			snapshot.stations.find((s) => s.id === "ina-formosa-sat")?.reading
				?.floodStatus,
		).toBe("evacuation");
	});

	it("T4-03: Paraguay DMH agency outage (AbortError) while Argentina INA telemetry remains live", async () => {
		fetchHarness.updateConfig({
			dmhIndexConvencional: {
				status: 200,
				body: buildDmhIndexConvencionalHtml([
					{
						localidad: "Asunción",
						fecha: "13-12-2026",
						nivelText: "4.30 m",
						variacionText: "+20 cm",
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
						variacionText: "+16 cm",
						code: "2000086211",
					},
					{
						localidad: "Concepción",
						fecha: "13-12-2026",
						nivelText: "5.90 m",
						variacionText: "+40 cm",
						code: "2000086134",
					},
				]),
				contentType: "text/html; charset=utf-8",
			},
			dmhVermas: {
				"2000086218": {
					status: 200,
					body: buildDmhVermasHtml("2000086218", {
						categories: ["12-12-2026", "13-12-2026"],
						data: [4.1, 4.3],
					}),
					contentType: "text/html; charset=utf-8",
				},
				"2000086134": {
					status: 200,
					body: buildDmhVermasHtml("2000086134", {
						categories: ["07-12-2026", "13-12-2026"],
						data: [5.5, 5.9],
					}),
					contentType: "text/html; charset=utf-8",
				},
			},
			inaSeries: {
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 1, timestart: "2026-12-13T15:00:00.000Z", valor: 7.05 },
					]),
				},
			},
		});
		await runWorkerCron();
		const baseline = (await fetchAndValidateSnapshot()).snapshot;
		const baseParaguayTrend = baseline.upstreamTrends.find(
			(t) => t.river === "paraguay",
		)!;

		vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
		fetchHarness.updateConfig({
			dmhVermas: {
				"2000086218": {
					throwError: new DOMException("Timed out", "AbortError"),
				},
				"2000086219": {
					throwError: new DOMException("Timed out", "AbortError"),
				},
				"2000086211": {
					throwError: new DOMException("Timed out", "AbortError"),
				},
				"2000086134": {
					throwError: new DOMException("Timed out", "AbortError"),
				},
			},
			dmhIndexConvencional: {
				throwError: new DOMException("Timed out", "AbortError"),
			},
			inaSeries: {
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 2, timestart: "2026-12-13T19:00:00.000Z", valor: 7.2 },
					]),
				},
			},
		});
		await runWorkerCron();

		const { snapshot } = await fetchAndValidateSnapshot();
		const sat = snapshot.stations.find(
			(s) => s.id === "ina-puerto-pilcomayo-sat",
		)!;
		const asuncion = snapshot.stations.find((s) => s.id === "dmh-asuncion")!;
		const concepcion = snapshot.stations.find(
			(s) => s.id === "dmh-concepcion",
		)!;
		const afterParaguayTrend = snapshot.upstreamTrends.find(
			(t) => t.river === "paraguay",
		)!;

		expect(sat.syncStatus).toBe("ok");
		expect(sat.reading?.levelMeters).toBeCloseTo(7.2, 2);
		expect(sat.reading?.floodStatus).toBe("alert");
		expect(["stale", "error"]).toContain(asuncion.syncStatus);
		expect(asuncion.reading?.levelMeters).toBeCloseTo(4.3, 2);
		expect(concepcion.reading?.levelMeters).toBeCloseTo(5.9, 2);
		expect(afterParaguayTrend.latestLevelMeters).toBeCloseTo(5.9, 2);
		expect(afterParaguayTrend.points.length).toBeGreaterThan(0);
		expect(afterParaguayTrend.points).toEqual(baseParaguayTrend.points);
	});

	it("T4-04: PNA scale 'S/E' outage at Puerto Pilcomayo while RHN-SAT (6950) remains live", async () => {
		await runWorkerCron();

		vi.setSystemTime(new Date("2026-12-13T20:05:00.000Z"));
		fetchHarness.updateConfig({
			inaSeries: {
				55: { status: 404, body: { message: "Not found" } },
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 99, timestart: "2026-12-13T19:00:00.000Z", valor: 7.19 },
					]),
				},
			},
			pnaAlturas: {
				status: 200,
				body: buildPnaAlturasHtml("se"),
				contentType: "text/html; charset=utf-8",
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
		expect(sat.syncStatus).toBe("ok");
		expect(sat.reading?.levelMeters).toBeCloseTo(7.19, 2);
		expect(sat.reading?.floodStatus).toBe("alert");
		expect(["stale", "error"]).toContain(pna.syncStatus);
		expect(pna.reading?.levelMeters).toBeCloseTo(6.86, 2);
	});

	it("T4-05: Severe drought / low-water crisis across both basins (-0.28 m anomaly & low thresholds)", async () => {
		fetchHarness.updateConfig({
			inaSeries: {
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 1, timestart: "2026-12-13T19:00:00.000Z", valor: 3.8 },
					]),
				},
				55: {
					status: 200,
					body: buildInaSeriesPayload(55, [
						{ id: 2, timestart: "2026-12-13T03:00:00.000Z", valor: 0.95 },
					]),
				},
				6951: {
					status: 200,
					body: buildInaSeriesPayload(6951, [
						{ id: 3, timestart: "2026-12-13T19:00:00.000Z", valor: 1.2 },
					]),
				},
				33396: {
					status: 200,
					body: buildInaSeriesPayload(33396, [
						{ id: 4, timestart: "2026-12-13T19:00:00.000Z", valor: -0.28 },
					]),
				},
				32025: {
					status: 200,
					body: buildInaSeriesPayload(
						32025,
						buildIna4hObservations(32025, 2.4, 1.55),
					),
				},
			},
			dmhIndexConvencional: {
				status: 200,
				body: buildDmhIndexConvencionalHtml([
					{
						localidad: "Asunción",
						fecha: "13-12-2026",
						nivelText: "0.62 m",
						variacionText: "-8 cm",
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
						nivelText: "1.05 m",
						variacionText: "-5 cm",
						code: "2000086211",
					},
					{
						localidad: "Concepción",
						fecha: "13-12-2026",
						nivelText: "1.45 m",
						variacionText: "-65 cm",
						code: "2000086134",
					},
				]),
				contentType: "text/html; charset=utf-8",
			},
			dmhVermas: {
				"2000086218": {
					status: 200,
					body: buildDmhVermasHtml("2000086218", {
						categories: ["12-12-2026", "13-12-2026"],
						data: [0.7, 0.62],
					}),
					contentType: "text/html; charset=utf-8",
				},
				"2000086211": {
					status: 200,
					body: buildDmhVermasHtml("2000086211", {
						categories: ["12-12-2026", "13-12-2026"],
						data: [1.1, 1.05],
					}),
					contentType: "text/html; charset=utf-8",
				},
				"2000086134": {
					status: 200,
					body: buildDmhVermasHtml("2000086134", {
						categories: ["07-12-2026", "13-12-2026"],
						data: [2.1, 1.45],
					}),
					contentType: "text/html; charset=utf-8",
				},
			},
		});

		await runWorkerCron();
		const { snapshot } = await fetchAndValidateSnapshot();

		expect(
			snapshot.stations.find((s) => s.id === "ina-puerto-pilcomayo-sat")
				?.reading?.floodStatus,
		).toBe("low");
		expect(
			snapshot.stations.find((s) => s.id === "ina-puerto-pilcomayo-pna")
				?.reading?.floodStatus,
		).toBe("low");
		expect(
			snapshot.stations.find((s) => s.id === "dmh-asuncion")?.reading
				?.floodStatus,
		).toBe("low");
		expect(
			snapshot.stations.find((s) => s.id === "ina-villa-guemes")?.reading
				?.levelMeters,
		).toBeCloseTo(-0.28, 2);

		for (const trend of snapshot.upstreamTrends) {
			expect(trend.trendDirection).toBe("falling");
			expect(trend.floodRiseApproaching).toBe(false);
		}
	});

	it("T4-06: Multi-cycle cron recovery & 10-day rollover (healthy -> total outage -> partial recovery -> full recovery)", async () => {
		// Tick 1: full health
		await runWorkerCron();
		const tick1 = (await fetchAndValidateSnapshot()).snapshot;
		expect(tick1.stations.every((s) => s.syncStatus === "ok")).toBe(true);
		expect(tick1.lastSuccessfulSyncAt).toBe(tick1.lastSyncAt);

		// Tick 2: total outage
		vi.setSystemTime(new Date("2026-12-14T19:05:00.000Z"));
		fetchHarness.updateConfig({
			failAllExternal: { status: 500, body: "Total outage" },
		});
		await runWorkerCron();
		const tick2 = (await fetchAndValidateSnapshot()).snapshot;
		expect(tick2.lastSuccessfulSyncAt).toBe(tick1.lastSuccessfulSyncAt);
		expect(Date.parse(tick2.lastSyncAt!)).toBeGreaterThan(
			Date.parse(tick1.lastSyncAt!),
		);
		expect(tick2.stations.every((s) => s.reading !== null)).toBe(true);
		expect(tick2.upstreamTrends).toHaveLength(tick1.upstreamTrends.length);
		for (const trend of tick2.upstreamTrends) {
			const prevTrend = tick1.upstreamTrends.find(
				(t) => t.river === trend.river,
			)!;
			expect(trend.latestLevelMeters).toBe(prevTrend.latestLevelMeters);
			expect(trend.points.length).toBeGreaterThan(0);
			expect(trend.points).toEqual(prevTrend.points);
		}

		// Tick 3: INA recovers (publishing fresh 15-12 observations), DMH still down
		vi.setSystemTime(new Date("2026-12-15T19:05:00.000Z"));
		fetchHarness.updateConfig({
			inaSeries: {
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 1, timestart: "2026-12-15T19:00:00.000Z", valor: 7.19 },
					]),
				},
				55: {
					status: 200,
					body: buildInaSeriesPayload(55, [
						{ id: 2, timestart: "2026-12-15T19:00:00.000Z", valor: 6.86 },
					]),
				},
				6951: {
					status: 200,
					body: buildInaSeriesPayload(6951, [
						{ id: 3, timestart: "2026-12-15T19:00:00.000Z", valor: 7.22 },
					]),
				},
				33396: {
					status: 200,
					body: buildInaSeriesPayload(33396, [
						{ id: 4, timestart: "2026-12-15T19:00:00.000Z", valor: 1.23 },
					]),
				},
				32025: {
					status: 200,
					body: buildInaSeriesPayload(
						32025,
						buildIna4hObservations(
							32025,
							3.0,
							3.4,
							"2026-12-08T19:00:00.000Z",
							43,
						),
					),
				},
			},
			dmhVermas: {
				"2000086218": { status: 503, body: "DMH down" },
				"2000086219": { status: 503, body: "DMH down" },
				"2000086211": { status: 503, body: "DMH down" },
				"2000086134": { status: 503, body: "DMH down" },
			},
			dmhIndexConvencional: { status: 503, body: "DMH down" },
		});
		await runWorkerCron();
		const tick3 = (await fetchAndValidateSnapshot()).snapshot;
		expect(
			tick3.stations
				.filter((s) => s.agency === "ina_alerta5")
				.every((s) => s.syncStatus === "ok"),
		).toBe(true);
		expect(
			tick3.stations
				.filter((s) => s.agency === "dmh_py")
				.every((s) => s.syncStatus !== "ok" && s.reading !== null),
		).toBe(true);
		const tick1Paraguay = tick1.upstreamTrends.find(
			(t) => t.river === "paraguay",
		)!;
		const tick3Paraguay = tick3.upstreamTrends.find(
			(t) => t.river === "paraguay",
		)!;
		expect(tick3Paraguay.latestLevelMeters).toBe(
			tick1Paraguay.latestLevelMeters,
		);
		expect(tick3Paraguay.points.length).toBeGreaterThan(0);
		expect(tick3Paraguay.points).toEqual(tick1Paraguay.points);

		// Tick 4: full recovery +3 days later (rolling 7-day prune); both agencies
		// publish fresh observations dated 16-12 within freshness thresholds.
		vi.setSystemTime(new Date("2026-12-16T19:05:00.000Z"));
		fetchHarness.updateConfig({
			inaSeries: {
				6950: {
					status: 200,
					body: buildInaSeriesPayload(6950, [
						{ id: 1, timestart: "2026-12-16T19:00:00.000Z", valor: 7.19 },
					]),
				},
				55: {
					status: 200,
					body: buildInaSeriesPayload(55, [
						{ id: 2, timestart: "2026-12-16T19:00:00.000Z", valor: 6.86 },
					]),
				},
				6951: {
					status: 200,
					body: buildInaSeriesPayload(6951, [
						{ id: 3, timestart: "2026-12-16T19:00:00.000Z", valor: 7.22 },
					]),
				},
				33396: {
					status: 200,
					body: buildInaSeriesPayload(33396, [
						{ id: 4, timestart: "2026-12-16T19:00:00.000Z", valor: 1.23 },
					]),
				},
				32025: {
					status: 200,
					body: buildInaSeriesPayload(
						32025,
						buildIna4hObservations(
							32025,
							3.4,
							4.2,
							"2026-12-09T19:00:00.000Z",
							43,
						),
					),
				},
			},
			dmhIndexConvencional: {
				status: 200,
				body: buildDmhIndexConvencionalHtml([
					{
						localidad: "Asunción",
						fecha: "16-12-2026",
						nivelText: "6.63 m",
						variacionText: "+25 cm",
						code: "2000086218",
					},
					{
						localidad: "Itá Enramada",
						fecha: "16-12-2026",
						nivelText: "6.96 m",
						variacionText: "+53 cm",
						code: "2000086219",
					},
					{
						localidad: "Villeta",
						fecha: "16-12-2026",
						nivelText: "6.74 m",
						variacionText: "+16 cm",
						code: "2000086211",
					},
					{
						localidad: "Concepción",
						fecha: "16-12-2026",
						nivelText: "7.54 m",
						variacionText: "+6 cm",
						code: "2000086134",
					},
				]),
				contentType: "text/html; charset=utf-8",
			},
			dmhVermas: {
				"2000086134": {
					status: 200,
					body: buildDmhVermasHtml("2000086134", {
						categories: [
							"10-12-2026",
							"11-12-2026",
							"12-12-2026",
							"13-12-2026",
							"14-12-2026",
							"15-12-2026",
							"16-12-2026",
						],
						data: [7.02, 7.16, 7.3, 7.42, 7.44, 7.48, 7.54],
					}),
					contentType: "text/html; charset=utf-8",
				},
			},
		});
		await runWorkerCron();
		const tick4 = (await fetchAndValidateSnapshot()).snapshot;
		expect(tick4.stations.every((s) => s.syncStatus === "ok")).toBe(true);
		expect(tick4.lastSuccessfulSyncAt).toBe(tick4.lastSyncAt);
		const mlpTrend = tick4.upstreamTrends.find(
			(t) => t.river === "pilcomayo",
		)!;
		const oldestAllowedMs = Date.parse("2026-12-09T19:00:00.000Z");
		expect(
			mlpTrend.points.every((p) => Date.parse(p.observedAt) >= oldestAllowedMs),
		).toBe(true);
	});

	it("T4-07-W: API R4 boundary audit ensures no historical or filter routes exist alongside live snapshot", async () => {
		await runWorkerCron();
		const { snapshot } = await fetchAndValidateSnapshot();
		expect(snapshot.stations.length).toBe(9);

		for (const forbidden of [
			"/api/hydrometry/history",
			"/api/hydrometry/filter",
			"/api/hydrometry/stations",
		]) {
			const res = await requestWorkerApi(forbidden);
			expect(res.status).toBe(404);
			expect(apiErrorResponseSchema.safeParse(await res.json()).success).toBe(
				true,
			);
		}
	});
});
