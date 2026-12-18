import { describe, expect, it } from "vitest";
import {
	computeTrendDirection,
	getStationCatalogEntry,
	getUpstreamStationForRiver,
	hydrometryReadingSchema,
	hydrometrySnapshotResponseSchema,
	hydrometryUpstreamTrendSchema,
	STATION_CATALOG,
} from "../../../shared/hydrometry";
import {
	computeAlertMarginMeters,
	computeFloodStatus,
	convertToMeters,
	ingestHydrometrySources,
	isFloodRiseApproaching,
	normalizeStationReading,
	normalizeUpstreamTrend,
	roundMeters,
	toHydrometryStationSnapshot,
} from "./normalizer";
import { DMH_INDEX_CONVENCIONAL_URL, DMH_VERMAS_CONVENCIONAL_URL } from "./sources/dmh";
import { INA_BASE_URL } from "./sources/ina";
import { PNA_ALTURAS_URL } from "./sources/pna";
import type { RawAgencyPayload } from "./sources/types";

function buildInaJson(seriesId: string, values: Array<[string, number]>) {
	return {
		id: Number(seriesId),
		unidades: { abrev: "m", nombre: "metros" },
		estacion: { nombre: `Station ${seriesId}` },
		observaciones: values.map(([timestart, valor], idx) => ({
			id: idx + 1,
			timestart,
			valor,
		})),
	};
}

function buildDmhVermasHtml(
	nombre: string,
	entries: Array<[string, number]>,
): string {
	const phpVars = {
		porPagina: "15",
		nombre,
		periodo: "mock",
		categories: entries.map(([d]) => d),
		data: entries.map(([, v]) => v),
	};
	return `<script>var php_vars = ${JSON.stringify(phpVars)};</script>`;
}

const FULL_DMH_INDEX_HTML = `
<table><tbody>
	<tr><td><span>Asunción</span></td><td><span>13-12-2026</span></td><td><span>6.63 m</span></td><td><span><i class="fa fa-arrow-up"></i>25 cm</span></td><td></td><td></td><td><a href="vermas_convencional.php?code=2000086218">v</a></td></tr>
	<tr><td><span>Ita Enramada</span></td><td><span>13-12-2026</span></td><td><span>6.96 m</span></td><td><span><i class="fa fa-arrow-down"></i>-16 cm</span></td><td></td><td></td><td><a href="vermas_convencional.php?code=2000086219">v</a></td></tr>
	<tr><td><span>Villeta</span></td><td><span>13-12-2026</span></td><td><span>6.74 m</span></td><td><span><i class="fa fa-arrow-up"></i>16 cm</span></td><td></td><td></td><td><a href="vermas_convencional.php?code=2000086211">v</a></td></tr>
	<tr><td><span>Concepción</span></td><td><span>13-12-2026</span></td><td><span>7.54 m</span></td><td><span><i class="fa fa-arrow-up"></i>12 cm</span></td><td></td><td></td><td><a href="vermas_convencional.php?code=2000086134">v</a></td></tr>
</tbody></table>
`;

describe("Cross-agency normalization & trend engine", () => {
	it("converts cm to m, computes station-specific floodStatus across PNA vs RHN-SAT gauge zeros, and validates against hydrometryReadingSchema", () => {
		const satEntry = getStationCatalogEntry("ina-puerto-pilcomayo-sat")!;
		const pnaEntry = getStationCatalogEntry("ina-puerto-pilcomayo-pna")!;
		const guemesEntry = getStationCatalogEntry("ina-villa-guemes")!;
		const fetchedAt = "2026-12-13T19:05:00.000Z";

		expect(convertToMeters(686, "cm")).toBe(6.86);
		expect(convertToMeters(-0.28, "m")).toBe(-0.28);

		const satReading = normalizeStationReading(
			satEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "6950",
				latest: {
					rawValue: 7.19,
					rawUnit: "m",
					observedAt: "2026-12-13T19:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: { value: 0.25, unit: "m" },
				deltaPeriodHours: 24,
				series: [],
			},
			fetchedAt,
		);
		expect(satReading?.floodStatus).toBe("alert");
		expect(satReading?.alertMarginMeters).toBe(0.08);
		expect(hydrometryReadingSchema.safeParse(satReading).success).toBe(true);

		const pnaReading = normalizeStationReading(
			pnaEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "55",
				latest: {
					rawValue: 686,
					rawUnit: "cm",
					observedAt: "2026-12-13T03:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: { value: -16, unit: "cm" },
				deltaPeriodHours: 24,
				series: [],
			},
			fetchedAt,
		);
		expect(pnaReading?.levelMeters).toBe(6.86);
		expect(pnaReading?.rawValue).toBe(686);
		expect(pnaReading?.rawUnit).toBe("cm");
		expect(pnaReading?.dailyDeltaMeters).toBe(-0.16);
		expect(pnaReading?.deltaPeriodHours).toBe(24);
		expect(pnaReading?.floodStatus).toBe("evacuation");
		expect(pnaReading?.alertMarginMeters).toBe(1.51);
		expect(hydrometryReadingSchema.safeParse(pnaReading).success).toBe(true);

		const negativeReading = normalizeStationReading(
			guemesEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "33396",
				latest: {
					rawValue: -0.28,
					rawUnit: "m",
					observedAt: "2026-12-13T19:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: null,
				deltaPeriodHours: null,
				series: [],
			},
			fetchedAt,
		);
		expect(negativeReading?.floodStatus).toBe("unknown");
		expect(negativeReading?.alertMarginMeters).toBeNull();
		expect(hydrometryReadingSchema.safeParse(negativeReading).success).toBe(true);

		expect(
			computeFloodStatus(1.0, {
				lowWaterLevelMeters: 1.0,
				alertLevelMeters: 4.5,
				evacuationLevelMeters: 5.5,
			}),
		).toBe("low");
		expect(computeAlertMarginMeters(4.5, 4.5)).toBe(0);
	});

	it("preserves the PNA 3-hour variation period on the normalized reading", () => {
		const pnaEntry = getStationCatalogEntry("ina-puerto-pilcomayo-pna")!;
		const reading = normalizeStationReading(
			pnaEntry,
			{
				sourceAgency: "pna",
				externalRef: "490",
				latest: {
					rawValue: 8.12,
					rawUnit: "m",
					observedAt: "2026-12-18T06:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: { value: 0.03, unit: "m" },
				deltaPeriodHours: 3,
				series: [],
			},
			"2026-12-18T06:05:00.000Z",
		);

		expect(reading?.dailyDeltaMeters).toBe(0.03);
		expect(reading?.deltaPeriodHours).toBe(3);
		expect(reading?.qualityWarning).toBeNull();
		expect(hydrometryReadingSchema.safeParse(reading).success).toBe(true);
	});

	it("flags implausible jumps against recent 24h samples, including readings after the jump", () => {
		const satEntry = getStationCatalogEntry("ina-puerto-pilcomayo-sat")!;
		const jumpReading = normalizeStationReading(
			satEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "6950",
				latest: {
					rawValue: 1.22,
					rawUnit: "m",
					observedAt: "2026-12-13T19:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: { value: -6.82, unit: "m" },
				deltaPeriodHours: 24,
				series: [
					{
						rawValue: 8.04,
						rawUnit: "m",
						observedAt: "2026-12-13T15:00:00.000Z",
						timePrecision: "instant",
					},
					{
						rawValue: 1.22,
						rawUnit: "m",
						observedAt: "2026-12-13T19:00:00.000Z",
						timePrecision: "instant",
					},
				],
			},
			"2026-12-13T19:05:00.000Z",
		);
		expect(jumpReading?.levelMeters).toBe(1.22);
		expect(jumpReading?.qualityWarning).toBe("suspicious_jump");

		const afterJumpReading = normalizeStationReading(
			satEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "6950",
				latest: {
					rawValue: 1.16,
					rawUnit: "m",
					observedAt: "2026-12-13T23:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: { value: -0.06, unit: "m" },
				deltaPeriodHours: 24,
				series: [
					{
						rawValue: 8.04,
						rawUnit: "m",
						observedAt: "2026-12-13T15:00:00.000Z",
						timePrecision: "instant",
					},
					{
						rawValue: 1.22,
						rawUnit: "m",
						observedAt: "2026-12-13T19:00:00.000Z",
						timePrecision: "instant",
					},
					{
						rawValue: 1.16,
						rawUnit: "m",
						observedAt: "2026-12-13T23:00:00.000Z",
						timePrecision: "instant",
					},
				],
			},
			"2026-12-13T23:05:00.000Z",
		);
		expect(afterJumpReading?.levelMeters).toBe(1.16);
		expect(afterJumpReading?.qualityWarning).toBe("suspicious_jump");
		expect(hydrometryReadingSchema.safeParse(afterJumpReading).success).toBe(
			true,
		);
	});

	it("keeps normal trends unmarked and flags fast jumps above 0.5 m/h", () => {
		const satEntry = getStationCatalogEntry("ina-puerto-pilcomayo-sat")!;
		const normalReading = normalizeStationReading(
			satEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "6950",
				latest: {
					rawValue: 7.19,
					rawUnit: "m",
					observedAt: "2026-12-13T19:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: { value: 0.25, unit: "m" },
				deltaPeriodHours: 24,
				series: [
					{
						rawValue: 6.94,
						rawUnit: "m",
						observedAt: "2026-12-12T19:00:00.000Z",
						timePrecision: "instant",
					},
					{
						rawValue: 7.19,
						rawUnit: "m",
						observedAt: "2026-12-13T19:00:00.000Z",
						timePrecision: "instant",
					},
				],
			},
			"2026-12-13T19:05:00.000Z",
		);
		expect(normalReading?.qualityWarning).toBeNull();

		const fastJumpReading = normalizeStationReading(
			satEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "6950",
				latest: {
					rawValue: 7.2,
					rawUnit: "m",
					observedAt: "2026-12-13T19:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: null,
				deltaPeriodHours: null,
				series: [
					{
						rawValue: 5.0,
						rawUnit: "m",
						observedAt: "2026-12-13T15:00:00.000Z",
						timePrecision: "instant",
					},
					{
						rawValue: 7.2,
						rawUnit: "m",
						observedAt: "2026-12-13T19:00:00.000Z",
						timePrecision: "instant",
					},
				],
			},
			"2026-12-13T19:05:00.000Z",
		);
		expect(fastJumpReading?.qualityWarning).toBe("suspicious_jump");
	});

	it("eliminates IEEE-754 drift around 0.05m deadband in normalizeUpstreamTrend and filters to 7-day window", () => {
		const misionEntry = getUpstreamStationForRiver("pilcomayo")!;
		const now = new Date("2026-12-13T19:00:00.000Z");

		// 1.15 - 1.10 in raw JS IEEE-754 is 0.04999999999999982; roundMeters produces 0.05 -> "rising"
		const risingPayload: RawAgencyPayload = {
			sourceAgency: "ina_alerta5",
			externalRef: "32025",
			latest: {
				rawValue: 1.15,
				rawUnit: "m",
				observedAt: "2026-12-13T19:00:00.000Z",
				timePrecision: "instant",
			},
			dailyDeltaRaw: null,
			deltaPeriodHours: null,
			series: [
				// Outside 7-day window (should be excluded!)
				{
					rawValue: 0.2,
					rawUnit: "m",
					observedAt: "2026-12-06T18:59:59.000Z",
					timePrecision: "instant",
				},
				{
					rawValue: 1.1,
					rawUnit: "m",
					observedAt: "2026-12-06T19:00:00.000Z",
					timePrecision: "instant",
				},
				{
					rawValue: 1.15,
					rawUnit: "m",
					observedAt: "2026-12-13T19:00:00.000Z",
					timePrecision: "instant",
				},
			],
		};

		const risingTrend = normalizeUpstreamTrend(misionEntry, risingPayload, now);
		expect(risingTrend.points).toHaveLength(2);
		expect(risingTrend.deltaMeters).toBe(0.05);
		expect(risingTrend.trendDirection).toBe("rising");
		expect(risingTrend.floodRiseApproaching).toBe(false);
		expect(hydrometryUpstreamTrendSchema.safeParse(risingTrend).success).toBe(true);

		const steadyPayload: RawAgencyPayload = {
			...risingPayload,
			series: [
				{
					rawValue: 1.1,
					rawUnit: "m",
					observedAt: "2026-12-07T03:00:00.000Z",
					timePrecision: "instant",
				},
				{
					rawValue: 1.149,
					rawUnit: "m",
					observedAt: "2026-12-13T19:00:00.000Z",
					timePrecision: "instant",
				},
			],
		};
		const steadyTrend = normalizeUpstreamTrend(misionEntry, steadyPayload, now);
		expect(steadyTrend.deltaMeters).toBe(0.049);
		expect(steadyTrend.trendDirection).toBe("steady");

		// Flood rise approaching when rising >= 0.75m or within 0.5m of alertLevel (5.50m)
		const floodTrend = normalizeUpstreamTrend(
			misionEntry,
			{
				...risingPayload,
				series: [
					{
						rawValue: 4.3,
						rawUnit: "m",
						observedAt: "2026-12-07T03:00:00.000Z",
						timePrecision: "instant",
					},
					{
						rawValue: 5.15,
						rawUnit: "m",
						observedAt: "2026-12-13T19:00:00.000Z",
						timePrecision: "instant",
					},
				],
			},
			now,
		);
		expect(floodTrend.deltaMeters).toBe(roundMeters(5.15 - 4.3));
		expect(floodTrend.trendDirection).toBe("rising");
		expect(floodTrend.floodRiseApproaching).toBe(true);

		// Day-precision DMH 7-day window filtering (excludes older than 7d, retains 06-12..13-12)
		const concepcionEntry = getUpstreamStationForRiver("paraguay")!;
		const dmhTrend = normalizeUpstreamTrend(
			concepcionEntry,
			{
				sourceAgency: "dmh_py",
				externalRef: "2000086134",
				latest: {
					rawValue: 7.54,
					rawUnit: "m",
					observedAt: "2026-12-13T03:00:00.000Z",
					timePrecision: "day",
				},
				dailyDeltaRaw: { value: 12, unit: "cm" },
				deltaPeriodHours: 24,
				series: [
					{
						rawValue: 5.58,
						rawUnit: "m",
						observedAt: "2026-12-05T03:00:00.000Z",
						timePrecision: "day",
					},
					{
						rawValue: 6.2,
						rawUnit: "m",
						observedAt: "2026-12-06T03:00:00.000Z",
						timePrecision: "day",
					},
					{
						rawValue: 7.54,
						rawUnit: "m",
						observedAt: "2026-12-13T03:00:00.000Z",
						timePrecision: "day",
					},
				],
			},
			now,
		);
		expect(dmhTrend.points).toHaveLength(2);
		expect(dmhTrend.earliestLevelMeters).toBe(6.2);
		expect(dmhTrend.latestLevelMeters).toBe(7.54);
		expect(dmhTrend.deltaMeters).toBe(1.34);
		expect(dmhTrend.floodRiseApproaching).toBe(true);
	});

	it("ingests all 10 catalog stations, deduplicates dmh-remanso proxy, and validates full snapshot contract", async () => {
		const fetchedUrls: string[] = [];
		const now = () => new Date("2026-12-13T19:00:00.000Z");

		const batch = await ingestHydrometrySources({
			now,
			fetchFn: async (input) => {
				const url = String(input);
				fetchedUrls.push(url);

				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6950`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6950", [
								["2026-12-12T19:00:00.000Z", 6.94],
								["2026-12-13T19:00:00.000Z", 7.19],
							]),
						),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/55`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("55", [
								["2026-12-12T03:00:00.000Z", 6.6],
								["2026-12-13T03:00:00.000Z", 6.86],
							]),
						),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6951`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6951", [["2026-12-13T19:00:00.000Z", 7.22]]),
						),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/33396`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("33396", [["2026-12-13T19:00:00.000Z", 1.23]]),
						),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/32025`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("32025", [
								["2026-12-06T19:00:00.000Z", 3.1],
								["2026-12-13T19:00:00.000Z", 3.95],
							]),
						),
					);
				}
				if (url === DMH_INDEX_CONVENCIONAL_URL) {
					return new Response(FULL_DMH_INDEX_HTML);
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086218`) {
					return new Response(
						buildDmhVermasHtml("Asunción", [
							["12-12-2026", 6.38],
							["13-12-2026", 6.63],
						]),
					);
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086219`) {
					return new Response(
						buildDmhVermasHtml("Itá Enramada", [
							["12-12-2026", 7.12],
							["13-12-2026", 6.96],
						]),
					);
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086211`) {
					return new Response(
						buildDmhVermasHtml("Villeta", [
							["12-12-2026", 6.58],
							["13-12-2026", 6.74],
						]),
					);
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086134`) {
					return new Response(
						buildDmhVermasHtml("Concepción", [
							["06-12-2026", 6.2],
							["13-12-2026", 7.54],
						]),
					);
				}

				return new Response("Not Found", { status: 404 });
			},
		});

		expect(batch.succeededCount).toBe(STATION_CATALOG.length);
		expect(batch.failedCount).toBe(0);
		expect(batch.upstreamTrends).toHaveLength(2);

		// Index entries serve Asunción, Itá Enramada, and Villeta without fetching vermas;
		// only upstream Concepción needs the full vermas series.
		const asuncionFetches = fetchedUrls.filter((u) =>
			u.includes("code=2000086218"),
		);
		expect(asuncionFetches).toHaveLength(0);
		const vermasFetches = fetchedUrls.filter((u) =>
			u.includes("vermas_convencional.php"),
		);
		expect(vermasFetches).toEqual([
			`${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086134`,
		]);

		const remanso = batch.stationResults.find(
			(r) => r.station.id === "dmh-remanso",
		)!;
		expect(remanso.station.isProxied).toBe(true);
		expect(remanso.station.proxySourceStationId).toBe("dmh-asuncion");
		expect(remanso.station.proxyNote).toContain("Asunción");
		expect(remanso.reading?.levelMeters).toBe(6.63);
		expect(remanso.reading?.dailyDeltaMeters).toBe(0.25);

		const ita = batch.stationResults.find(
			(r) => r.station.id === "dmh-ita-enramada",
		)!;
		expect(ita.reading?.dailyDeltaMeters).toBe(-0.16);

		const snapshotPayload = {
			generatedAt: batch.fetchedAt,
			lastSyncAt: batch.fetchedAt,
			lastSuccessfulSyncAt: batch.fetchedAt,
			stations: batch.stationResults.map(toHydrometryStationSnapshot),
			upstreamTrends: batch.upstreamTrends,
		};
		expect(hydrometrySnapshotResponseSchema.parse(snapshotPayload)).toBeDefined();
	});

	it("uses PNA as primary, falls back to INA 55 when PNA fails/unavailable/stale, and preserves error isolation", async () => {
		const now = () => new Date("2026-12-13T19:00:00.000Z");
		const buildPnaHtml = (value: string, date = "13/DEC/26 - 1800") => `
			<table><tbody><tr>
				<th>PILCOMAYO</th><td>PARAGUAY</td><td>${value}</td><td>0.10</td><td>24</td>
				<td><b>${date}</b></td><td>CRECE</td><td></td><td>6.76</td>
				<td>12/DEC/26 - 1800</td><td>5.35</td><td>6.00</td>
				<td><a href="/alturas/?page=historico&tiempo=7&id=490\r">H</a></td>
			</tr></tbody></table>
		`;
		const buildIna55 = (observations: Array<[string, number | null]>) =>
			new Response(
				JSON.stringify({
					id: 55,
					unidades: { abrev: "m", nombre: "metros" },
					observaciones: observations.map(([timestart, valor], idx) => ({
						id: idx + 1,
						timestart,
						valor,
					})),
				}),
			);

		const primaryBatch = await ingestHydrometrySources({
			now,
			fetchFn: async (input) => {
				const url = String(input);
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/55`)) {
					return new Response("INA down", { status: 500 });
				}
				if (url === PNA_ALTURAS_URL) {
					return new Response(buildPnaHtml("6.86"));
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6950`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6950", [["2026-12-13T19:00:00.000Z", 7.19]]),
						),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/33396`)) {
					throw new Error("Simulated network timeout");
				}
				if (url === DMH_INDEX_CONVENCIONAL_URL) {
					return new Response("DMH index error", { status: 503 });
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086218`) {
					return new Response(
						buildDmhVermasHtml("Asunción", [
							["12-12-2026", 6.38],
							["13-12-2026", 6.63],
						]),
					);
				}
				return new Response("Not Found", { status: 404 });
			},
		});
		const pnaStation = primaryBatch.stationResults.find(
			(r) => r.station.id === "ina-puerto-pilcomayo-pna",
		)!;
		expect(pnaStation.usedFallback).toBe(false);
		expect(pnaStation.syncStatus).toBe("ok");
		expect(pnaStation.reading?.levelMeters).toBe(6.86);
		expect(pnaStation.reading?.floodStatus).toBe("evacuation");

		// Other healthy stations still succeed despite DMH index failure and 33396 timeout
		expect(
			primaryBatch.stationResults.find(
				(r) => r.station.id === "ina-puerto-pilcomayo-sat",
			)?.syncStatus,
		).toBe("ok");
		expect(
			primaryBatch.stationResults.find(
				(r) => r.station.id === "dmh-asuncion",
			)?.syncStatus,
		).toBe("ok");
		expect(
			primaryBatch.stationResults.find(
				(r) => r.station.id === "ina-villa-guemes",
			)?.syncStatus,
		).toBe("error");

		const scenarioStation = async (
			fetcher: (url: string) => Response | Promise<Response>,
		) => {
			const batch = await ingestHydrometrySources({
				now,
				fetchFn: async (input) => {
					const url = String(input);
					if (url === PNA_ALTURAS_URL) {
						return fetcher(url);
					}
					if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/55`)) {
						return fetcher(url);
					}
					return new Response("Not Found", { status: 404 });
				},
			});
			return batch.stationResults.find(
				(r) => r.station.id === "ina-puerto-pilcomayo-pna",
			)!;
		};

		// PNA S/E falls back to fresh INA series 55
		const seFallback = await scenarioStation(async (url) => {
			if (String(url) === PNA_ALTURAS_URL) {
				return new Response(buildPnaHtml("S/E"));
			}
			return buildIna55([["2026-12-13T19:00:00.000Z", 6.5]]);
		});
		expect(seFallback.usedFallback).toBe(true);
		expect(seFallback.syncStatus).toBe("ok");
		expect(seFallback.reading?.levelMeters).toBe(6.5);

		// PNA S/E with failing INA 55 marks the station as error
		const seWithFailedFallback = await scenarioStation(async (url) => {
			if (String(url) === PNA_ALTURAS_URL) {
				return new Response(buildPnaHtml("S/E"));
			}
			return new Response("INA down", { status: 500 });
		});
		expect(seWithFailedFallback.usedFallback).toBe(true);
		expect(seWithFailedFallback.syncStatus).toBe("error");
		expect(seWithFailedFallback.reading).toBeNull();
		expect(seWithFailedFallback.error).toContain("unavailable");

		// Stale PNA (>12h) falls back to fresh INA 55
		const stalePnaFallback = await scenarioStation(async (url) => {
			if (String(url) === PNA_ALTURAS_URL) {
				return new Response(buildPnaHtml("6.70", "13/DEC/26 - 0000"));
			}
			return buildIna55([["2026-12-13T19:00:00.000Z", 6.4]]);
		});
		expect(stalePnaFallback.usedFallback).toBe(true);
		expect(stalePnaFallback.syncStatus).toBe("ok");
		expect(stalePnaFallback.reading?.levelMeters).toBe(6.4);

		// PNA HTTP failure with empty INA 55 also returns error
		const emptyFallback = await scenarioStation(async (url) => {
			if (String(url) === PNA_ALTURAS_URL) {
				return new Response("PNA down", { status: 503 });
			}
			return buildIna55([["2026-12-13T03:00:00.000Z", null]]);
		});
		expect(emptyFallback.usedFallback).toBe(true);
		expect(emptyFallback.syncStatus).toBe("error");
		expect(emptyFallback.reading).toBeNull();
		expect(emptyFallback.error).toContain("returned no observations");

		// Healthy PNA succeeds even when INA 55 has no observations
		const pnaWithEmptyIna = await scenarioStation(async (url) => {
			if (String(url) === PNA_ALTURAS_URL) {
				return new Response(buildPnaHtml("5.50"));
			}
			return buildIna55([["2026-12-13T03:00:00.000Z", null]]);
		});
		expect(pnaWithEmptyIna.usedFallback).toBe(false);
		expect(pnaWithEmptyIna.syncStatus).toBe("ok");
		expect(pnaWithEmptyIna.reading?.levelMeters).toBe(5.5);
		expect(pnaWithEmptyIna.reading?.floodStatus).toBe("alert");
	});

	it("applies source freshness thresholds and falls back from stale or missing DMH index entries to vermas", async () => {
		const now = () => new Date("2026-12-13T19:00:00.000Z");
		const indexHtml = `
			<table><tbody>
				<tr><td><span>Asunción</span></td><td><span>11-12-2026</span></td><td><span>1.11 m</span></td><td><span>1 cm</span></td><td></td><td></td><td><a href="vermas_convencional.php?code=2000086218">v</a></td></tr>
				<tr><td><span>Villeta</span></td><td><span>13-12-2026</span></td><td><span>6.74 m</span></td><td><span>16 cm</span></td><td></td><td></td><td><a href="vermas_convencional.php?code=2000086211">v</a></td></tr>
			</tbody></table>
		`;
		const batch = await ingestHydrometrySources({
			now,
			fetchFn: async (input) => {
				const url = String(input);
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6950`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6950", [["2026-12-12T12:00:00.000Z", 7.0]]),
						),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6951`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6951", [["2026-12-13T18:30:00.000Z", 7.22]]),
						),
					);
				}
				if (url === DMH_INDEX_CONVENCIONAL_URL) {
					return new Response(indexHtml);
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086218`) {
					return new Response(
						buildDmhVermasHtml("Asunción", [
							["12-12-2026", 6.38],
							["13-12-2026", 6.63],
						]),
					);
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086219`) {
					return new Response(
						buildDmhVermasHtml("Ita Enramada", [["13-12-2026", 6.96]]),
					);
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086134`) {
					return new Response(
						buildDmhVermasHtml("Concepción", [["13-12-2026", 7.54]]),
					);
				}
				return new Response("Not Found", { status: 404 });
			},
		});

		const find = (id: string) =>
			batch.stationResults.find((r) => r.station.id === id)!;

		// Stale index entry (>36h) triggers fresh vermas fallback
		expect(find("dmh-asuncion").usedFallback).toBe(true);
		expect(find("dmh-asuncion").syncStatus).toBe("ok");
		expect(find("dmh-asuncion").reading?.levelMeters).toBe(6.63);

		// Fresh index entry is used directly
		expect(find("dmh-villeta").usedFallback).toBe(false);
		expect(find("dmh-villeta").syncStatus).toBe("ok");
		expect(find("dmh-villeta").reading?.levelMeters).toBe(6.74);

		// Missing index entry triggers vermas fallback
		expect(find("dmh-ita-enramada").usedFallback).toBe(true);
		expect(find("dmh-ita-enramada").syncStatus).toBe("ok");
		expect(find("dmh-ita-enramada").reading?.levelMeters).toBe(6.96);

		// Stale INA (>18h) is rejected while fresh INA succeeds
		expect(find("ina-puerto-pilcomayo-sat").syncStatus).toBe("error");
		expect(find("ina-puerto-pilcomayo-sat").reading).toBeNull();
		expect(find("ina-puerto-pilcomayo-sat").error).toContain("stale observation");
		expect(find("ina-formosa-sat").syncStatus).toBe("ok");
	});

	it("rounds alertLevelMeters - FLOOD_RISE_ALERT_BUFFER_METERS against IEEE-754 drift (0.8 - 0.5)", () => {
		expect(
			isFloodRiseApproaching({
				latestLevelMeters: 0.3,
				deltaMeters: 0.1,
				trendDirection: "rising",
				alertLevelMeters: 0.8,
			}),
		).toBe(true);

		expect(
			isFloodRiseApproaching({
				latestLevelMeters: 0.299,
				deltaMeters: 0.1,
				trendDirection: "rising",
				alertLevelMeters: 0.8,
			}),
		).toBe(false);
	});

	it("launches INA series fetches concurrently with DMH indexconvencional fetch", async () => {
		let resolveDmhIndex!: (res: Response) => void;
		const dmhIndexGate = new Promise<Response>((resolve) => {
			resolveDmhIndex = resolve;
		});
		let inaStartedBeforeDmhIndexResolved = false;
		let dmhIndexResolved = false;

		const batchPromise = ingestHydrometrySources({
			now: () => new Date("2026-12-13T19:00:00.000Z"),
			fetchFn: async (input) => {
				const url = String(input);
				if (url === DMH_INDEX_CONVENCIONAL_URL) {
					return await dmhIndexGate;
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/`)) {
					if (!dmhIndexResolved) {
						inaStartedBeforeDmhIndexResolved = true;
						dmhIndexResolved = true;
						resolveDmhIndex(new Response(FULL_DMH_INDEX_HTML));
					}
					return new Response(
						JSON.stringify(
							buildInaJson("6950", [["2026-12-13T19:00:00.000Z", 7.0]]),
						),
					);
				}
				return new Response("Not Found", { status: 404 });
			},
		});

		await batchPromise;
		expect(inaStartedBeforeDmhIndexResolved).toBe(true);
	});

	it("normalizes -0 rawValue to +0 and validates numeric guards", () => {
		const guemesEntry = getStationCatalogEntry("ina-villa-guemes")!;
		const fetchedAt = "2026-12-13T19:00:00.000Z";
		const reading = normalizeStationReading(
			guemesEntry,
			{
				sourceAgency: "ina_alerta5",
				externalRef: "33396",
				latest: {
					rawValue: -0,
					rawUnit: "m",
					observedAt: "2026-12-13T18:00:00.000Z",
					timePrecision: "instant",
				},
				dailyDeltaRaw: { value: -0, unit: "cm" },
				deltaPeriodHours: 24,
				series: [],
			},
			fetchedAt,
		);
		expect(reading).not.toBeNull();
		expect(Object.is(reading?.rawValue, -0)).toBe(false);
		expect(Object.is(reading?.levelMeters, -0)).toBe(false);
		expect(Object.is(reading?.dailyDeltaMeters, -0)).toBe(false);
		expect(reading?.rawValue).toBe(0);
		expect(reading?.levelMeters).toBe(0);
		expect(reading?.dailyDeltaMeters).toBe(0);

		expect(
			normalizeStationReading(
				guemesEntry,
				{
					sourceAgency: "ina_alerta5",
					externalRef: "33396",
					latest: null,
					dailyDeltaRaw: null,
					deltaPeriodHours: null,
					series: [],
				},
				fetchedAt,
			),
		).toBeNull();

		expect(() => roundMeters(Number.NaN)).toThrow(RangeError);
		expect(() => convertToMeters(Number.POSITIVE_INFINITY, "m")).toThrow(
			RangeError,
		);
		expect(() => computeTrendDirection(Number.NaN)).toThrow(RangeError);
		expect(
			isFloodRiseApproaching({
				latestLevelMeters: 3.0,
				deltaMeters: 0.75,
				trendDirection: "rising",
				alertLevelMeters: null,
			}),
		).toBe(true);
	});

	it("handles 7.5d/8d out-of-window observations and filters future-timestamped observations consistently between reading and trend", async () => {
		const misionEntry = getUpstreamStationForRiver("pilcomayo")!;
		const concepcionEntry = getUpstreamStationForRiver("paraguay")!;
		const now = new Date("2026-12-13T19:00:00.000Z");

		// 7.5 days old instant observation: reading exists while 7d trend is empty
		const obs75d = new Date(now.getTime() - 7.5 * 86_400_000).toISOString();
		const oldInaPayload: RawAgencyPayload = {
			sourceAgency: "ina_alerta5",
			externalRef: "32025",
			latest: {
				rawValue: 5.8,
				rawUnit: "m",
				observedAt: obs75d,
				timePrecision: "instant",
			},
			dailyDeltaRaw: null,
			deltaPeriodHours: null,
			series: [
				{
					rawValue: 5.8,
					rawUnit: "m",
					observedAt: obs75d,
					timePrecision: "instant",
				},
			],
		};
		expect(normalizeStationReading(misionEntry, oldInaPayload, now.toISOString())?.levelMeters).toBe(
			5.8,
		);
		const oldInaTrend = normalizeUpstreamTrend(misionEntry, oldInaPayload, now);
		expect(oldInaTrend.points).toEqual([]);
		expect(oldInaTrend.latestLevelMeters).toBeNull();

		// Future-timestamped observation (> now) is excluded from both reading and trend
		const futureObs = new Date(now.getTime() + 3_600_000).toISOString();
		const validObs = new Date(now.getTime() - 3_600_000).toISOString();
		const mixedFuturePayload: RawAgencyPayload = {
			sourceAgency: "ina_alerta5",
			externalRef: "32025",
			latest: {
				rawValue: 9.9,
				rawUnit: "m",
				observedAt: futureObs,
				timePrecision: "instant",
			},
			dailyDeltaRaw: { value: 4.1, unit: "m" },
			deltaPeriodHours: 24,
			series: [
				{
					rawValue: 5.8,
					rawUnit: "m",
					observedAt: validObs,
					timePrecision: "instant",
				},
				{
					rawValue: 9.9,
					rawUnit: "m",
					observedAt: futureObs,
					timePrecision: "instant",
				},
			],
		};
		const filteredReading = normalizeStationReading(
			misionEntry,
			mixedFuturePayload,
			now.toISOString(),
		);
		expect(filteredReading?.levelMeters).toBe(5.8);
		expect(filteredReading?.observedAt).toBe(validObs);
		expect(filteredReading?.dailyDeltaMeters).toBeNull();
		const filteredTrend = normalizeUpstreamTrend(
			misionEntry,
			mixedFuturePayload,
			now,
		);
		expect(filteredTrend.points).toEqual([
			{ observedAt: validObs, levelMeters: 5.8 },
		]);

		// All-future observations return null reading and empty trend
		const allFutureReading = normalizeStationReading(
			concepcionEntry,
			{
				sourceAgency: "dmh_py",
				externalRef: "2000086134",
				latest: {
					rawValue: 6.4,
					rawUnit: "m",
					observedAt: "2026-12-14T03:00:00.000Z",
					timePrecision: "day",
				},
				dailyDeltaRaw: null,
				deltaPeriodHours: null,
				series: [
					{
						rawValue: 6.4,
						rawUnit: "m",
						observedAt: "2026-12-14T03:00:00.000Z",
						timePrecision: "day",
					},
				],
			},
			now.toISOString(),
		);
		expect(allFutureReading).toBeNull();

		expect(normalizeUpstreamTrend(concepcionEntry, null, now).points).toEqual([]);

		// Verify ingestHydrometrySources marks all-future INA series as error with empty trendPoints
		const futureBatch = await ingestHydrometrySources({
			now: () => now,
			fetchFn: async (input) => {
				const url = String(input);
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/32025`)) {
					return new Response(
						JSON.stringify(buildInaJson("32025", [[futureObs, 9.5]])),
					);
				}
				return new Response("Not Found", { status: 404 });
			},
		});
		const mlpResult = futureBatch.stationResults.find(
			(r) => r.station.id === "ina-mision-la-paz",
		);
		expect(mlpResult?.syncStatus).toBe("error");
		expect(mlpResult?.reading).toBeNull();
		expect(mlpResult?.trendPoints).toEqual([]);
	});

	it("marks empty non-PNA INA (6950) and DMH (2000086218) latest readings and normalization failures as error with source isolation", async () => {
		const now = () => new Date("2026-12-13T19:00:00.000Z");

		const emptyBatch = await ingestHydrometrySources({
			now,
			fetchFn: async (input) => {
				const url = String(input);
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6950`)) {
					return new Response(
						JSON.stringify({
							id: 6950,
							unidades: { abrev: "m", nombre: "metros" },
							observaciones: [],
						}),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6951`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6951", [["2026-12-13T19:00:00.000Z", 7.22]]),
						),
					);
				}
				if (url === DMH_INDEX_CONVENCIONAL_URL) {
					return new Response("Not Found", { status: 404 });
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086218`) {
					return new Response(
						`<script>var php_vars = ${JSON.stringify({
							nombre: "Asunción",
							periodo: "mock",
							categories: ["13-12-2026"],
							data: ["S/D"],
						})};</script>`,
					);
				}
				return new Response("Not Found", { status: 404 });
			},
		});

		const sat6950 = emptyBatch.stationResults.find(
			(r) => r.station.id === "ina-puerto-pilcomayo-sat",
		);
		const asuncionEmpty = emptyBatch.stationResults.find(
			(r) => r.station.id === "dmh-asuncion",
		);
		const remansoEmpty = emptyBatch.stationResults.find(
			(r) => r.station.id === "dmh-remanso",
		);
		const formosaOk = emptyBatch.stationResults.find(
			(r) => r.station.id === "ina-formosa-sat",
		);

		expect(sat6950?.syncStatus).toBe("error");
		expect(sat6950?.reading).toBeNull();
		expect(sat6950?.error).toContain("No valid observations returned for INA series 6950");

		expect(asuncionEmpty?.syncStatus).toBe("error");
		expect(asuncionEmpty?.reading).toBeNull();
		expect(asuncionEmpty?.error).toContain("No valid observations returned for DMH station 2000086218");

		expect(remansoEmpty?.syncStatus).toBe("error");
		expect(remansoEmpty?.reading).toBeNull();
		expect(formosaOk?.syncStatus).toBe("ok");

		// Overflowing numeric payloads (1e307 -> Infinity after *1000 rounding) trigger Zod validation catch paths
		const catchBatch = await ingestHydrometrySources({
			now,
			fetchFn: async (input) => {
				const url = String(input);
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6950`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6950", [["2026-12-13T19:00:00.000Z", 1e307]]),
						),
					);
				}
				if (url.startsWith(`${INA_BASE_URL}/obs/puntual/series/6951`)) {
					return new Response(
						JSON.stringify(
							buildInaJson("6951", [["2026-12-13T19:00:00.000Z", 7.22]]),
						),
					);
				}
				if (url === DMH_INDEX_CONVENCIONAL_URL) {
					return new Response("Not Found", { status: 404 });
				}
				if (url === `${DMH_VERMAS_CONVENCIONAL_URL}?code=2000086218`) {
					return new Response(
						buildDmhVermasHtml("Asunción", [["13-12-2026", 1e307]]),
					);
				}
				return new Response("Not Found", { status: 404 });
			},
		});

		const satCatch = catchBatch.stationResults.find(
			(r) => r.station.id === "ina-puerto-pilcomayo-sat",
		);
		const asuncionCatch = catchBatch.stationResults.find(
			(r) => r.station.id === "dmh-asuncion",
		);
		const formosaCatchOk = catchBatch.stationResults.find(
			(r) => r.station.id === "ina-formosa-sat",
		);

		expect(satCatch?.syncStatus).toBe("error");
		expect(satCatch?.reading).toBeNull();
		expect(satCatch?.trendPoints).toEqual([]);
		expect(satCatch?.error).toBeTruthy();

		expect(asuncionCatch?.syncStatus).toBe("error");
		expect(asuncionCatch?.reading).toBeNull();
		expect(asuncionCatch?.trendPoints).toEqual([]);
		expect(asuncionCatch?.error).toBeTruthy();

		expect(formosaCatchOk?.syncStatus).toBe("ok");
	});
});
