import { describe, expect, it } from "vitest";
import {
	STATION_CATALOG,
	type HydrometryStationSnapshot,
	type HydrometryUpstreamTrend,
} from "../../../shared/api";
import { buildRiverLevelRows, getRiverLevelObservedAt } from "./river-levels";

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
				buildStation("dmh-remanso"),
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
		expect(byId.get("dmh-remanso")?.displayName).toBe("Puente Remanso");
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
