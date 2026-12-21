import { describe, expect, it } from "vitest";
import {
	STATION_CATALOG,
	type HydrometryStationSnapshot,
	type HydrometryUpstreamTrend,
} from "../../../shared/api";
import {
	buildRiverLevelRows,
	compareToReferenceLevel,
	getDailyTrendSummary,
	getRemainingLevelRows,
	getReferenceLevelsForStation,
	getRiverLevelObservedAt,
	getUpstreamRow,
	selectHeroStation,
} from "./river-levels";

function buildStation(
	stationId: string,
	overrides: Partial<HydrometryStationSnapshot> = {},
): HydrometryStationSnapshot {
	const entry = STATION_CATALOG.find((s) => s.id === stationId);
	if (!entry) {
		throw new Error(`Unknown catalog station ${stationId}`);
	}
	return {
		id: entry.id,
		name: entry.name,
		river: entry.river,
		country: entry.country,
		agency: entry.agency,
		role: entry.role,
		coordinates: [...entry.coordinates],
		scaleSystem: entry.scaleSystem,
		isProxied: entry.isProxied,
		proxySourceStationId: entry.proxySourceStationId,
		proxyNote: entry.proxyNote,
		reading: null,
		syncStatus: "pending",
		lastError: null,
		...overrides,
	};
}

function buildReading(
	levelMeters: number,
	dailyDeltaMeters: number | null = 0,
): HydrometryStationSnapshot["reading"] {
	return {
		levelMeters,
		rawValue: levelMeters,
		rawUnit: "m",
		dailyDeltaMeters,
		floodStatus: "normal",
		alertMarginMeters: -1,
		alertLevelMeters: 5.35,
		evacuationLevelMeters: 6.0,
		lowWaterLevelMeters: 1.4,
		observedAt: "2026-12-13T12:00:00.000Z",
		fetchedAt: "2026-12-13T18:00:00.000Z",
		timePrecision: "instant",
	};
}

function buildTrend(
	overrides: Partial<HydrometryUpstreamTrend> = {},
): HydrometryUpstreamTrend {
	return {
		river: "pilcomayo",
		stationId: "ina-mision-la-paz",
		stationName: "Misión La Paz (Upstream Pilcomayo)",
		country: "AR",
		agency: "ina_alerta5",
		coordinates: [-62.523611, -22.3775],
		scaleSystem: "INA_RHN_SAT_ZERO",
		rangeDays: 7,
		latestLevelMeters: 5.15,
		earliestLevelMeters: 3.9,
		deltaMeters: 1.25,
		trendDirection: "rising",
		floodRiseApproaching: true,
		alertLevelMeters: 5.5,
		evacuationLevelMeters: 6.5,
		points: [{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 5.15 }],
		...overrides,
	};
}

describe("buildRiverLevelRows", () => {
	it("groups by river (Paraguay first) ordered from río arriba to río abajo", () => {
		const stations = [
			buildStation("ina-formosa-sat"),
			buildStation("ina-mision-la-paz"),
			buildStation("dmh-asuncion"),
			buildStation("dmh-concepcion"),
			buildStation("ina-villa-guemes"),
			buildStation("ina-puerto-pilcomayo-sat"),
		];

		const sections = buildRiverLevelRows({ stations, upstreamTrends: [] });

		expect(sections.map((s) => s.river)).toEqual(["paraguay", "pilcomayo"]);
		expect(sections[0].rows.map((r) => r.station.id)).toEqual([
			"dmh-concepcion",
			"dmh-asuncion",
			"ina-puerto-pilcomayo-sat",
			"ina-formosa-sat",
		]);
		expect(sections[1].rows.map((r) => r.station.id)).toEqual([
			"ina-mision-la-paz",
			"ina-villa-guemes",
		]);
	});

	it("joins the 7-day trend by stationId and leaves the rest without trend", () => {
		const trend = buildTrend();
		const sections = buildRiverLevelRows({
			stations: [buildStation("ina-mision-la-paz"), buildStation("ina-villa-guemes")],
			upstreamTrends: [trend],
		});
		const rows = sections.flatMap((s) => s.rows);
		expect(rows.find((r) => r.station.id === "ina-mision-la-paz")?.trend).toBe(trend);
		expect(rows.find((r) => r.station.id === "ina-villa-guemes")?.trend).toBeNull();
	});

	it("uses colloquial display names and zone labels without upstream wording", () => {
		const sections = buildRiverLevelRows({
			stations: [
				buildStation("ina-mision-la-paz"),
				buildStation("dmh-concepcion"),
				buildStation("dmh-asuncion"),
				buildStation("ina-puerto-pilcomayo-pna"),
				buildStation("dmh-villeta"),
			],
			upstreamTrends: [],
		});
		const byId = new Map(
			sections.flatMap((s) => s.rows).map((r) => [r.station.id, r]),
		);

		expect(byId.get("ina-mision-la-paz")?.displayName).toBe("Misión La Paz");
		expect(byId.get("ina-mision-la-paz")?.zoneLabel).toBe(
			"Río arriba · nos avisa con tiempo",
		);
		expect(byId.get("dmh-concepcion")?.displayName).toBe("Concepción");
		expect(byId.get("dmh-asuncion")?.displayName).toBe("Asunción");
		expect(byId.get("ina-puerto-pilcomayo-pna")?.displayName).toBe(
			"Puerto Pilcomayo · PNA",
		);
		expect(byId.get("ina-puerto-pilcomayo-pna")?.zoneLabel).toBe(
			"Acá, en Clorinda",
		);
		expect(byId.get("dmh-villeta")?.zoneLabel).toBe("Río abajo");
		for (const row of byId.values()) {
			expect(row.displayName).not.toMatch(/upstream/i);
			expect(row.zoneLabel ?? "").not.toMatch(/upstream/i);
		}
	});

	it("resolves the reading date from the last trend point, then the reading, then none", () => {
		const trend = buildTrend({
			points: [
				{ observedAt: "2026-12-07T12:00:00.000Z", levelMeters: 3.9 },
				{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 5.15 },
			],
		});
		const withTrend = buildStation("ina-mision-la-paz");
		expect(getRiverLevelObservedAt({ station: withTrend, trend })).toEqual({
			observedAt: "2026-12-13T12:00:00.000Z",
			timePrecision: "instant",
		});

		const withReading = buildStation("dmh-asuncion", {
			reading: {
				levelMeters: 3.12,
				rawValue: 312,
				rawUnit: "cm",
				dailyDeltaMeters: 0.04,
				floodStatus: "normal",
				alertMarginMeters: -1.38,
				alertLevelMeters: 4.5,
				evacuationLevelMeters: 5.5,
				lowWaterLevelMeters: 1.0,
				observedAt: "2026-12-13T12:00:00.000Z",
				fetchedAt: "2026-12-13T18:00:00.000Z",
				timePrecision: "day",
			},
		});
		expect(getRiverLevelObservedAt({ station: withReading, trend: null })).toEqual({
			observedAt: "2026-12-13T12:00:00.000Z",
			timePrecision: "day",
		});
		expect(getRiverLevelObservedAt({ station: buildStation("dmh-asuncion"), trend: null })).toBeNull();

		const sections = buildRiverLevelRows({
			stations: [withTrend],
			upstreamTrends: [trend],
		});
		const row = sections[0].rows[0];
		expect(row.observedAt).toBe("2026-12-13T12:00:00.000Z");
		expect(row.observationTimePrecision).toBe("instant");
	});

	it("marks visibility only when visibleStationIds is provided", () => {
		const stations = [buildStation("dmh-asuncion"), buildStation("dmh-villeta")];

		const withoutVisibility = buildRiverLevelRows({
			stations,
			upstreamTrends: [],
		});
		expect(
			withoutVisibility.flatMap((s) => s.rows).every((r) => r.isVisibleOnMap === null),
		).toBe(true);

		const withVisibility = buildRiverLevelRows({
			stations,
			upstreamTrends: [],
			visibleStationIds: new Set(["dmh-asuncion"]),
		});
		const rows = withVisibility.flatMap((s) => s.rows);
		expect(rows.find((r) => r.station.id === "dmh-asuncion")?.isVisibleOnMap).toBe(true);
		expect(rows.find((r) => r.station.id === "dmh-villeta")?.isVisibleOnMap).toBe(false);
	});
});

describe("selectHeroStation", () => {
	it("prefers the PNA scale station that owns the historical marks", () => {
		const pna = buildStation("ina-puerto-pilcomayo-pna", {
			reading: buildReading(7.53),
		});
		const sat = buildStation("ina-puerto-pilcomayo-sat", {
			reading: buildReading(7.6),
		});

		expect(selectHeroStation([sat, pna])).toEqual({
			station: pna,
			isFallback: false,
		});
	});

	it("falls back to the SAT gauge only when the PNA scale has no reading", () => {
		const pna = buildStation("ina-puerto-pilcomayo-pna");
		const sat = buildStation("ina-puerto-pilcomayo-sat", {
			reading: buildReading(7.6),
		});

		expect(selectHeroStation([pna, sat])).toEqual({
			station: sat,
			isFallback: true,
		});
	});

	it("keeps the canonical station when neither gauge has a reading", () => {
		const pna = buildStation("ina-puerto-pilcomayo-pna");
		const sat = buildStation("ina-puerto-pilcomayo-sat");

		expect(selectHeroStation([pna, sat])).toEqual({
			station: pna,
			isFallback: false,
		});
		expect(selectHeroStation([buildStation("dmh-asuncion")])).toBeNull();
	});
});

describe("getDailyTrendSummary", () => {
	it("classifies the 24 h delta with the shared steady deadband", () => {
		const stationWithDelta = (delta: number | null) =>
			buildStation("ina-puerto-pilcomayo-pna", {
				reading: buildReading(7.53, delta),
			});

		expect(getDailyTrendSummary(stationWithDelta(0.33))).toEqual({
			deltaMeters: 0.33,
			direction: "rising",
			periodHours: 24,
		});
		expect(getDailyTrendSummary(stationWithDelta(0.04))).toEqual({
			deltaMeters: 0.04,
			direction: "steady",
			periodHours: 24,
		});
		expect(getDailyTrendSummary(stationWithDelta(-0.2))).toEqual({
			deltaMeters: -0.2,
			direction: "falling",
			periodHours: 24,
		});
		expect(getDailyTrendSummary(stationWithDelta(null))).toEqual({
			deltaMeters: null,
			direction: null,
			periodHours: null,
		});
		expect(
			getDailyTrendSummary(buildStation("ina-puerto-pilcomayo-pna")),
		).toEqual({ deltaMeters: null, direction: null, periodHours: null });
	});

	it("keeps a non-24h PNA variation period from the reading", () => {
		const station = buildStation("ina-puerto-pilcomayo-pna", {
			reading: {
				...buildReading(8.12, 0.03)!,
				deltaPeriodHours: 3,
			},
		});

		expect(getDailyTrendSummary(station)).toEqual({
			deltaMeters: 0.03,
			direction: "steady",
			periodHours: 3,
		});
	});
});

describe("section partition for hero, upstream and remaining rows", () => {
	it("exposes the upstream row and hides only the displayed hero gauge from the remaining grid", () => {
		const sections = buildRiverLevelRows({
			stations: [
				buildStation("dmh-concepcion"),
				buildStation("dmh-asuncion"),
				buildStation("ina-puerto-pilcomayo-pna"),
				buildStation("ina-puerto-pilcomayo-sat"),
				buildStation("ina-formosa-sat"),
			],
			upstreamTrends: [],
		});
		const paraguay = sections.find((section) => section.river === "paraguay")!;

		expect(getUpstreamRow(paraguay)?.station.id).toBe("dmh-concepcion");
		expect(
			getRemainingLevelRows(paraguay, "ina-puerto-pilcomayo-pna").map(
				(row) => row.station.id,
			),
		).toEqual([
			"dmh-asuncion",
			"ina-puerto-pilcomayo-sat",
			"ina-formosa-sat",
		]);
		expect(
			getRemainingLevelRows(paraguay, "ina-puerto-pilcomayo-sat").map(
				(row) => row.station.id,
			),
		).toEqual([
			"dmh-asuncion",
			"ina-puerto-pilcomayo-pna",
			"ina-formosa-sat",
		]);
	});
});

describe("compareToReferenceLevel", () => {
	const mark2014 = { levelMeters: 7.85 };

	it("reports how far below, equal, or above the mark the current level is", () => {
		expect(compareToReferenceLevel(7.28, mark2014)).toEqual({
			state: "below",
			deltaMeters: -0.57,
		});
		expect(compareToReferenceLevel(7.85, mark2014)).toEqual({
			state: "equal",
			deltaMeters: 0,
		});
		expect(compareToReferenceLevel(8.1, mark2014)).toEqual({
			state: "above",
			deltaMeters: 0.25,
		});
		expect(compareToReferenceLevel(7.854, mark2014)).toEqual({
			state: "equal",
			deltaMeters: 0,
		});
	});

	it("is unavailable without a finite current level", () => {
		for (const current of [null, undefined, Number.NaN]) {
			expect(compareToReferenceLevel(current, mark2014)).toEqual({
				state: "unavailable",
				deltaMeters: null,
			});
		}
	});
});

describe("getReferenceLevelsForStation", () => {
	it("keeps only the requested station marks sorted by peak date", () => {
		const marks = [
			{
				id: "puerto-pilcomayo-pna-2019",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "2019",
				levelMeters: 8.03,
				peakObservedAt: "2019-05-29T03:00:00.000Z",
				source: "INA Alerta5 serie 55 (PNA)",
			},
			{
				id: "puerto-pilcomayo-pna-1983",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "1983",
				levelMeters: 9.22,
				peakObservedAt: "1983-05-30T15:00:00.000Z",
				source: "INA Alerta5 serie 55 (PNA)",
			},
			{
				id: "misla-2019",
				stationId: "ina-mision-la-paz",
				label: "2019",
				levelMeters: 6.5,
				peakObservedAt: "2019-05-29T03:00:00.000Z",
				source: "INA Alerta5 serie 55 (PNA)",
			},
		];

		expect(
			getReferenceLevelsForStation(marks, "ina-puerto-pilcomayo-pna").map(
				(mark) => mark.label,
			),
		).toEqual(["1983", "2019"]);
		expect(getReferenceLevelsForStation(undefined, "ina-puerto-pilcomayo-pna")).toEqual(
			[],
		);
	});

	it("places undated marks after dated peaks ordered by level then label", () => {
		const marks = [
			{
				id: "puerto-pilcomayo-pna-extra-b",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "Referencia B",
				levelMeters: 10.4,
				peakObservedAt: null,
				source: "Referencia",
			},
			{
				id: "puerto-pilcomayo-pna-defensa",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "Altura de la defensa",
				levelMeters: 10.4,
				peakObservedAt: null,
				source: "Defensa costera de Clorinda (escala PNA)",
			},
			{
				id: "puerto-pilcomayo-pna-baja",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "Referencia menor",
				levelMeters: 9.5,
				peakObservedAt: null,
				source: "Referencia",
			},
			{
				id: "puerto-pilcomayo-pna-2019",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "2019",
				levelMeters: 8.03,
				peakObservedAt: "2019-05-29T03:00:00.000Z",
				source: "INA Alerta5 serie 55 (PNA)",
			},
			{
				id: "puerto-pilcomayo-pna-1983",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "1983",
				levelMeters: 9.22,
				peakObservedAt: "1983-05-30T15:00:00.000Z",
				source: "INA Alerta5 serie 55 (PNA)",
			},
		];

		expect(
			getReferenceLevelsForStation(marks, "ina-puerto-pilcomayo-pna").map(
				(mark) => mark.label,
			),
		).toEqual([
			"1983",
			"2019",
			"Referencia menor",
			"Altura de la defensa",
			"Referencia B",
		]);
	});
});
