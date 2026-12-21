import { describe, expect, it } from "vitest";
import * as apiModule from "./api";
import * as hydrometryModule from "./hydrometry";
import {
	computeTrendDirection,
	getReferenceStations,
	getStationCatalogEntry,
	getUpstreamStationForRiver,
	hydrometryReadingSchema,
	hydrometrySnapshotResponseSchema,
	hydrometryStationSnapshotSchema,
	hydrometryUpstreamTrendSchema,
	isCoordinateWithinBounds,
	STATION_CATALOG,
	STATION_CATALOG_BY_ID,
	stationCatalogEntrySchema,
	stationCatalogSchema,
	TREND_STEADY_DEADBAND_METERS,
	UPSTREAM_TREND_RANGE_DAYS,
	type HydrometrySnapshotResponse,
	type HydrometryStationSnapshot,
	type HydrometryUpstreamTrend,
	type LonLatBounds,
	type ReadonlyStationCatalogEntry,
	type StationCatalogEntry,
} from "./hydrometry";

const CLORINDA_TEST_BOUNDS: LonLatBounds = [
	[-57.86, -25.4],
	[-57.52, -25.16],
];

const FIXED_GENERATED_AT = "2026-12-13T19:05:00.000Z";
const FIXED_SYNC_AT = "2026-12-13T19:00:00.000Z";
const FIXED_OBSERVED_AT = "2026-12-13T19:00:00.000Z";

function createValidStationSnapshot(
	overrides: Partial<HydrometryStationSnapshot> = {},
): HydrometryStationSnapshot {
	return {
		id: "ina-puerto-pilcomayo-sat",
		name: "Puerto Pilcomayo (RHN-SAT)",
		river: "paraguay",
		country: "AR",
		agency: "ina_alerta5",
		role: "reference",
		coordinates: [-57.650278, -25.371944],
		scaleSystem: "INA_RHN_SAT_ZERO",
		isProxied: false,
		proxySourceStationId: null,
		proxyNote: null,
		reading: {
			levelMeters: 7.19,
			rawValue: 7.19,
			rawUnit: "m",
			dailyDeltaMeters: 0.22,
			floodStatus: "alert",
			alertMarginMeters: 0.08,
			alertLevelMeters: 7.11,
			evacuationLevelMeters: 7.76,
			lowWaterLevelMeters: 4.16,
			observedAt: FIXED_OBSERVED_AT,
			fetchedAt: FIXED_SYNC_AT,
			timePrecision: "instant",
		},
		syncStatus: "ok",
		lastError: null,
		...overrides,
	};
}

function createValidUpstreamTrend(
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
		rangeDays: UPSTREAM_TREND_RANGE_DAYS,
		latestLevelMeters: 3.19,
		earliestLevelMeters: 3.88,
		deltaMeters: -0.69,
		trendDirection: "falling",
		floodRiseApproaching: false,
		alertLevelMeters: 5.5,
		evacuationLevelMeters: 6.5,
		points: [
			{ observedAt: "2026-12-06T19:00:00.000Z", levelMeters: 3.88 },
			{ observedAt: FIXED_OBSERVED_AT, levelMeters: 3.19 },
		],
		...overrides,
	};
}

function createValidSnapshotResponse(
	overrides: Partial<HydrometrySnapshotResponse> = {},
): HydrometrySnapshotResponse {
	return {
		generatedAt: FIXED_GENERATED_AT,
		lastSyncAt: FIXED_SYNC_AT,
		lastSuccessfulSyncAt: FIXED_SYNC_AT,
		stations: [
			createValidStationSnapshot(),
			createValidStationSnapshot({
				id: "dmh-asuncion",
				name: "Asunción",
				country: "PY",
				agency: "dmh_py",
				coordinates: [-57.64869, -25.27207],
				scaleSystem: "DMH_ANNP_ZERO",
				reading: {
					levelMeters: 6.63,
					rawValue: 6.63,
					rawUnit: "m",
					dailyDeltaMeters: 0.25,
					floodStatus: "evacuation",
					alertMarginMeters: 2.13,
					alertLevelMeters: 4.5,
					evacuationLevelMeters: 5.5,
					lowWaterLevelMeters: 1.0,
					observedAt: "2026-12-13T12:00:00.000Z",
					fetchedAt: FIXED_SYNC_AT,
					timePrecision: "day",
				},
				syncStatus: "stale",
				lastError: null,
			}),
			createValidStationSnapshot({
				id: "dmh-ita-enramada",
				name: "Itá Enramada",
				country: "PY",
				agency: "dmh_py",
				coordinates: [-57.64, -25.356111],
				scaleSystem: "DMH_ANNP_ZERO",
				reading: null,
				syncStatus: "error",
				lastError: "Upstream HTTP 503",
			}),
			createValidStationSnapshot({
				id: "ina-villa-guemes",
				name: "Villa Gral. Güemes",
				river: "pilcomayo",
				country: "AR",
				agency: "ina_alerta5",
				coordinates: [-59.499722, -24.746944],
				scaleSystem: "INA_RHN_SAT_ZERO",
				reading: null,
				syncStatus: "pending",
				lastError: null,
			}),
		],
		upstreamTrends: [
			createValidUpstreamTrend(),
			createValidUpstreamTrend({
				river: "paraguay",
				stationId: "dmh-concepcion",
				stationName: "Concepción (Upstream Paraguay)",
				country: "PY",
				agency: "dmh_py",
				coordinates: [-57.4439, -23.45766],
				scaleSystem: "DMH_ANNP_ZERO",
				latestLevelMeters: 7.54,
				earliestLevelMeters: 5.58,
				deltaMeters: 1.96,
				trendDirection: "rising",
				floodRiseApproaching: true,
				alertLevelMeters: 6.0,
				evacuationLevelMeters: 7.0,
				points: [
					{ observedAt: "2026-12-06T12:00:00.000Z", levelMeters: 5.58 },
					{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 7.54 },
				],
			}),
		],
		referenceLevels: [
			{
				id: "puerto-pilcomayo-pna-1983",
				stationId: "ina-puerto-pilcomayo-pna",
				label: "1983",
				levelMeters: 9.22,
				peakObservedAt: "1983-05-30T15:00:00.000Z",
				source: "INA Alerta5 serie 55 (PNA)",
			},
		],
		...overrides,
	};
}

describe("Suite 1 — STATION_CATALOG invariants & helpers", () => {
	it("contains the exact 9 curated stations, frozen and schema-valid with unique IDs", () => {
		expect(Object.isFrozen(STATION_CATALOG)).toBe(true);
		expect(STATION_CATALOG).toHaveLength(9);
		expect(() => stationCatalogSchema.parse(STATION_CATALOG)).not.toThrow();

		const ids = STATION_CATALOG.map((station) => station.id);
		expect(new Set(ids).size).toBe(9);
		expect(ids).not.toContain("dmh-remanso");
		expect(getStationCatalogEntry("dmh-remanso")).toBeUndefined();

		for (const station of STATION_CATALOG) {
			expect(Object.isFrozen(station)).toBe(true);
			expect(Object.isFrozen(station.coordinates)).toBe(true);
			expect(() => stationCatalogEntrySchema.parse(station)).not.toThrow();
		}
	});

	it("deep-freezes STATION_CATALOG, getReferenceStations(), and locks down STATION_CATALOG_BY_ID at runtime", () => {
		const referenceStations = getReferenceStations();
		expect(Object.isFrozen(referenceStations)).toBe(true);
		expect(Object.isFrozen(STATION_CATALOG_BY_ID)).toBe(true);
		expect(STATION_CATALOG_BY_ID).toBeInstanceOf(Map);
		expect(STATION_CATALOG_BY_ID.size).toBe(9);
		expect(STATION_CATALOG_BY_ID.has("dmh-asuncion")).toBe(true);
		expect(STATION_CATALOG_BY_ID.get("dmh-asuncion")?.name).toBe("Asunción");
		expect(STATION_CATALOG_BY_ID.has("dmh-remanso")).toBe(false);
		expect(Array.from(STATION_CATALOG_BY_ID.keys())).toHaveLength(9);
		expect(Array.from(STATION_CATALOG_BY_ID.values())).toHaveLength(9);
		expect(Array.from(STATION_CATALOG_BY_ID.entries())).toHaveLength(9);
		expect([...STATION_CATALOG_BY_ID]).toHaveLength(9);

		const firstEntry = STATION_CATALOG[0];
		expect(() => {
			(STATION_CATALOG as unknown as unknown[]).push(firstEntry);
		}).toThrow(TypeError);
		expect(() => {
			(firstEntry as unknown as { name: string }).name = "mutated";
		}).toThrow(TypeError);
		expect(() => {
			(firstEntry.coordinates as unknown as number[])[0] = 0;
		}).toThrow(TypeError);
		expect(() => {
			(referenceStations as unknown as unknown[]).push(firstEntry);
		}).toThrow(TypeError);

		const mutableMapView = STATION_CATALOG_BY_ID as unknown as Map<
			string,
			ReadonlyStationCatalogEntry
		>;
		expect(() => mutableMapView.set("injected", firstEntry)).toThrow(TypeError);
		expect(() => mutableMapView.set("injected", firstEntry)).toThrow(
			"STATION_CATALOG_BY_ID is read-only",
		);
		expect(() => mutableMapView.delete("dmh-asuncion")).toThrow(TypeError);
		expect(() => mutableMapView.clear()).toThrow(TypeError);
		expect(STATION_CATALOG_BY_ID.size).toBe(9);
		expect(STATION_CATALOG_BY_ID.has("injected")).toBe(false);
	});

	it("matches exact metadata, coordinates, externalRefs, scales, and thresholds for all 9 stations", () => {
		const expectedStations: Array<{
			id: string;
			river: StationCatalogEntry["river"];
			country: StationCatalogEntry["country"];
			agency: StationCatalogEntry["agency"];
			role: StationCatalogEntry["role"];
			coordinates: [number, number];
			scaleSystem: StationCatalogEntry["scaleSystem"];
			externalRef: string;
			low: number | null;
			alert: number | null;
			evac: number | null;
			inBounds: boolean;
		}> = [
			{
				id: "ina-puerto-pilcomayo-sat",
				river: "paraguay",
				country: "AR",
				agency: "ina_alerta5",
				role: "reference",
				coordinates: [-57.650278, -25.371944],
				scaleSystem: "INA_RHN_SAT_ZERO",
				externalRef: "6950",
				low: 4.16,
				alert: 7.11,
				evac: 7.76,
				inBounds: true,
			},
			{
				id: "ina-puerto-pilcomayo-pna",
				river: "paraguay",
				country: "AR",
				agency: "ina_alerta5",
				role: "reference",
				coordinates: [-57.65, -25.366667],
				scaleSystem: "PNA_PORT_ZERO",
				externalRef: "55",
				low: 1.4,
				alert: 5.35,
				evac: 6.0,
				inBounds: true,
			},
			{
				id: "dmh-asuncion",
				river: "paraguay",
				country: "PY",
				agency: "dmh_py",
				role: "reference",
				coordinates: [-57.64869, -25.27207],
				scaleSystem: "DMH_ANNP_ZERO",
				externalRef: "2000086218",
				low: 1.0,
				alert: 4.5,
				evac: 5.5,
				inBounds: true,
			},
			{
				id: "dmh-ita-enramada",
				river: "paraguay",
				country: "PY",
				agency: "dmh_py",
				role: "reference",
				coordinates: [-57.64, -25.356111],
				scaleSystem: "DMH_ANNP_ZERO",
				externalRef: "2000086219",
				low: null,
				alert: null,
				evac: null,
				inBounds: true,
			},
			{
				id: "dmh-villeta",
				river: "paraguay",
				country: "PY",
				agency: "dmh_py",
				role: "reference",
				coordinates: [-57.570908, -25.513139],
				scaleSystem: "DMH_ANNP_ZERO",
				externalRef: "2000086211",
				low: 1.25,
				alert: 5.5,
				evac: 7.5,
				inBounds: false,
			},
			{
				id: "ina-formosa-sat",
				river: "paraguay",
				country: "AR",
				agency: "ina_alerta5",
				role: "reference",
				coordinates: [-58.161944, -26.183056],
				scaleSystem: "INA_RHN_SAT_ZERO",
				externalRef: "6951",
				low: 1.6,
				alert: 7.8,
				evac: 8.3,
				inBounds: false,
			},
			{
				id: "ina-villa-guemes",
				river: "pilcomayo",
				country: "AR",
				agency: "ina_alerta5",
				role: "reference",
				coordinates: [-59.499722, -24.746944],
				scaleSystem: "INA_RHN_SAT_ZERO",
				externalRef: "33396",
				low: null,
				alert: null,
				evac: null,
				inBounds: false,
			},
			{
				id: "ina-mision-la-paz",
				river: "pilcomayo",
				country: "AR",
				agency: "ina_alerta5",
				role: "upstream",
				coordinates: [-62.523611, -22.3775],
				scaleSystem: "INA_RHN_SAT_ZERO",
				externalRef: "32025",
				low: null,
				alert: 5.5,
				evac: 6.5,
				inBounds: false,
			},
			{
				id: "dmh-concepcion",
				river: "paraguay",
				country: "PY",
				agency: "dmh_py",
				role: "upstream",
				coordinates: [-57.4439, -23.45766],
				scaleSystem: "DMH_ANNP_ZERO",
				externalRef: "2000086134",
				low: 1.56,
				alert: 6.0,
				evac: 7.0,
				inBounds: false,
			},
		];

		for (const expected of expectedStations) {
			const station = getStationCatalogEntry(expected.id);
			expect(station).toBeDefined();
			expect(station?.river).toBe(expected.river);
			expect(station?.country).toBe(expected.country);
			expect(station?.agency).toBe(expected.agency);
			expect(station?.role).toBe(expected.role);
			expect(station?.coordinates).toEqual(expected.coordinates);
			expect(station?.scaleSystem).toBe(expected.scaleSystem);
			expect(station?.externalRef).toBe(expected.externalRef);
			expect(station?.lowWaterLevelMeters).toBe(expected.low);
			expect(station?.alertLevelMeters).toBe(expected.alert);
			expect(station?.evacuationLevelMeters).toBe(expected.evac);
			expect(
				isCoordinateWithinBounds(station!.coordinates, CLORINDA_TEST_BOUNDS),
			).toBe(expected.inBounds);
		}
	});

	it("preserves distinct Puerto Pilcomayo gauge-zero scales and enforces threshold ordering", () => {
		const sat = getStationCatalogEntry("ina-puerto-pilcomayo-sat")!;
		const pna = getStationCatalogEntry("ina-puerto-pilcomayo-pna")!;

		expect(sat.scaleSystem).toBe("INA_RHN_SAT_ZERO");
		expect(pna.scaleSystem).toBe("PNA_PORT_ZERO");
		expect(sat.alertLevelMeters).not.toBe(pna.alertLevelMeters);
		expect(sat.evacuationLevelMeters).not.toBe(pna.evacuationLevelMeters);
		expect(sat.lowWaterLevelMeters).not.toBe(pna.lowWaterLevelMeters);

		for (const station of STATION_CATALOG) {
			if (
				station.lowWaterLevelMeters !== null &&
				station.alertLevelMeters !== null
			) {
				expect(station.lowWaterLevelMeters).toBeLessThan(
					station.alertLevelMeters,
				);
			}
			if (
				station.alertLevelMeters !== null &&
				station.evacuationLevelMeters !== null
			) {
				expect(station.alertLevelMeters).toBeLessThan(
					station.evacuationLevelMeters,
				);
			}
			if (
				station.lowWaterLevelMeters !== null &&
				station.evacuationLevelMeters !== null
			) {
				expect(station.lowWaterLevelMeters).toBeLessThan(
					station.evacuationLevelMeters,
				);
			}
		}

		const base = { ...sat };
		expect(
			stationCatalogEntrySchema.safeParse({
				...base,
				lowWaterLevelMeters: 7.5,
				alertLevelMeters: 7.11,
			}).success,
		).toBe(false);
		expect(
			stationCatalogEntrySchema.safeParse({
				...base,
				alertLevelMeters: 7.76,
				evacuationLevelMeters: 7.76,
			}).success,
		).toBe(false);
		expect(
			stationCatalogEntrySchema.safeParse({
				...base,
				lowWaterLevelMeters: 8.0,
				alertLevelMeters: null,
				evacuationLevelMeters: 7.76,
			}).success,
		).toBe(false);
	});

	it("enforces at most one upstream station per river in catalog and provides lookup helpers", () => {
		const upstreamStations = STATION_CATALOG.filter(
			(station) => station.role === "upstream",
		);
		expect(upstreamStations).toHaveLength(2);
		expect(getUpstreamStationForRiver("pilcomayo")?.id).toBe(
			"ina-mision-la-paz",
		);
		expect(getUpstreamStationForRiver("paraguay")?.id).toBe("dmh-concepcion");
		expect(getReferenceStations()).toHaveLength(7);
		expect(getStationCatalogEntry("non-existent")).toBeUndefined();

		const pilcomayoUpstream = getUpstreamStationForRiver("pilcomayo")!;
		expect(
			stationCatalogSchema.safeParse([
				...STATION_CATALOG,
				{
					...pilcomayoUpstream,
					id: "extra-pilcomayo-upstream",
					externalRef: "99999",
				},
			]).success,
		).toBe(false);

		expect(
			stationCatalogSchema.safeParse([
				...STATION_CATALOG,
				{ ...pilcomayoUpstream },
			]).success,
		).toBe(false);
	});

	it("evaluates coordinate bounds and trend direction deadband deterministically", () => {
		expect(
			isCoordinateWithinBounds([-57.86, -25.4], CLORINDA_TEST_BOUNDS),
		).toBe(true);
		expect(
			isCoordinateWithinBounds([-57.52, -25.16], CLORINDA_TEST_BOUNDS),
		).toBe(true);
		expect(
			isCoordinateWithinBounds([Number.NaN, -25.3], CLORINDA_TEST_BOUNDS),
		).toBe(false);

		expect(TREND_STEADY_DEADBAND_METERS).toBe(0.05);
		expect(computeTrendDirection(0)).toBe("steady");
		expect(computeTrendDirection(0.0499)).toBe("steady");
		expect(computeTrendDirection(-0.0499)).toBe("steady");
		expect(computeTrendDirection(0.05)).toBe("rising");
		expect(computeTrendDirection(-0.05)).toBe("falling");
		expect(() => computeTrendDirection(Number.NaN)).toThrow(RangeError);
		expect(() => computeTrendDirection(Number.POSITIVE_INFINITY)).toThrow(
			RangeError,
		);
	});
});

describe("Suite 2 — Proxy metadata consistency", () => {
	it("keeps all catalog entries non-proxied", () => {
		for (const station of STATION_CATALOG) {
			expect(station.isProxied).toBe(false);
			expect(station.proxySourceStationId).toBeNull();
			expect(station.proxyNote).toBeNull();
		}
	});

	it("rejects inconsistent proxy metadata on catalog entries, catalog arrays, and station snapshots", () => {
		const asuncion = getStationCatalogEntry("dmh-asuncion")!;
		const proxyEntry = {
			...asuncion,
			id: "test-proxy-station",
			isProxied: true,
			proxySourceStationId: asuncion.id,
			proxyNote: "Correlated to DMH Asunción (test fixture).",
		};
		const snapshotBase = createValidStationSnapshot();

		expect(
			stationCatalogEntrySchema.safeParse({
				...proxyEntry,
				proxySourceStationId: null,
			}).success,
		).toBe(false);
		expect(
			stationCatalogEntrySchema.safeParse({
				...proxyEntry,
				proxyNote: null,
			}).success,
		).toBe(false);
		expect(
			stationCatalogEntrySchema.safeParse({
				...proxyEntry,
				proxyNote: "   ",
			}).success,
		).toBe(false);
		expect(
			stationCatalogEntrySchema.safeParse({
				...proxyEntry,
				proxySourceStationId: proxyEntry.id,
			}).success,
		).toBe(false);
		expect(
			stationCatalogEntrySchema.safeParse({
				...asuncion,
				proxySourceStationId: "test-proxy-station",
			}).success,
		).toBe(false);
		expect(
			stationCatalogEntrySchema.safeParse({
				...asuncion,
				proxyNote: "Unexpected note",
			}).success,
		).toBe(false);

		expect(
			stationCatalogSchema.safeParse([
				...STATION_CATALOG,
				proxyEntry,
			]).success,
		).toBe(true);
		expect(
			stationCatalogSchema.safeParse([
				...STATION_CATALOG,
				{
					...proxyEntry,
					proxySourceStationId: "missing-station",
				},
			]).success,
		).toBe(false);

		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...snapshotBase,
				isProxied: true,
				proxySourceStationId: null,
				proxyNote: null,
			}).success,
		).toBe(false);
		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...snapshotBase,
				isProxied: true,
				proxySourceStationId: snapshotBase.id,
				proxyNote: "Self-proxy",
			}).success,
		).toBe(false);
		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...snapshotBase,
				isProxied: false,
				proxySourceStationId: "dmh-asuncion",
				proxyNote: null,
			}).success,
		).toBe(false);
	});
});

describe("Suite 3 — hydrometrySnapshotResponseSchema positive & negative validation", () => {
	it("accepts valid full and minimal snapshots with strict UTC timestamps", () => {
		const fullSnapshot = createValidSnapshotResponse();
		expect(() =>
			hydrometrySnapshotResponseSchema.parse(fullSnapshot),
		).not.toThrow();

		const minimalSnapshot = createValidSnapshotResponse({
			lastSyncAt: null,
			lastSuccessfulSyncAt: null,
			stations: [],
			upstreamTrends: [],
		});
		expect(() =>
			hydrometrySnapshotResponseSchema.parse(minimalSnapshot),
		).not.toThrow();
	});

	it("rejects non-UTC offsets, date-only strings, lowercase z, and invalid calendar dates", () => {
		const invalidTimestamps = [
			"2026-12-13T16:00:00-03:00",
			"2026-12-13T19:00:00+00:00",
			"2026-12-13",
			"2026-02-30T00:00:00Z",
			"2026-12-13T19:00:00z",
		];

		for (const badTs of invalidTimestamps) {
			expect(
				hydrometrySnapshotResponseSchema.safeParse(
					createValidSnapshotResponse({ generatedAt: badTs }),
				).success,
			).toBe(false);
			expect(
				hydrometrySnapshotResponseSchema.safeParse(
					createValidSnapshotResponse({ lastSyncAt: badTs }),
				).success,
			).toBe(false);
			expect(
				hydrometrySnapshotResponseSchema.safeParse(
					createValidSnapshotResponse({ lastSuccessfulSyncAt: badTs }),
				).success,
			).toBe(false);
			expect(
				hydrometrySnapshotResponseSchema.safeParse(
					createValidSnapshotResponse({
						stations: [
							createValidStationSnapshot({
								reading: {
									...createValidStationSnapshot().reading!,
									observedAt: badTs,
								},
							}),
						],
					}),
				).success,
			).toBe(false);
			expect(
				hydrometrySnapshotResponseSchema.safeParse(
					createValidSnapshotResponse({
						stations: [
							createValidStationSnapshot({
								reading: {
									...createValidStationSnapshot().reading!,
									fetchedAt: badTs,
								},
							}),
						],
					}),
				).success,
			).toBe(false);
			expect(
				hydrometrySnapshotResponseSchema.safeParse(
					createValidSnapshotResponse({
						upstreamTrends: [
							createValidUpstreamTrend({
								points: [{ observedAt: badTs, levelMeters: 3.5 }],
							}),
						],
					}),
				).success,
			).toBe(false);
		}
	});

	it("validates coordinate bounds and rejects malformed tuples, non-finite numbers, invalid enums, and duplicate station IDs", () => {
		expect(
			hydrometryStationSnapshotSchema.safeParse(
				createValidStationSnapshot({ coordinates: [-180, -90] }),
			).success,
		).toBe(true);
		expect(
			hydrometryStationSnapshotSchema.safeParse(
				createValidStationSnapshot({ coordinates: [180, 90] }),
			).success,
		).toBe(true);

		const invalidCoordinates: unknown[] = [
			[-180.01, -25],
			[180.01, -25],
			[-57, -90.01],
			[-57, 90.01],
			[-57.65],
			[-57.65, -25.37, 10],
			[Number.NaN, -25.37],
			[-57.65, Number.POSITIVE_INFINITY],
		];

		for (const badCoords of invalidCoordinates) {
			expect(
				hydrometryStationSnapshotSchema.safeParse({
					...createValidStationSnapshot(),
					coordinates: badCoords,
				}).success,
			).toBe(false);
		}

		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...createValidStationSnapshot(),
				reading: {
					...createValidStationSnapshot().reading!,
					levelMeters: Number.NaN,
				},
			}).success,
		).toBe(false);
		expect(
			hydrometrySnapshotResponseSchema.safeParse({
				...createValidSnapshotResponse(),
				upstreamTrends: [
					{
						...createValidUpstreamTrend(),
						deltaMeters: Number.POSITIVE_INFINITY,
					},
				],
			}).success,
		).toBe(false);
		expect(
			hydrometrySnapshotResponseSchema.safeParse({
				...createValidSnapshotResponse(),
				upstreamTrends: [
					{
						...createValidUpstreamTrend(),
						rangeDays: 14,
					},
				],
			}).success,
		).toBe(false);
		expect(
			hydrometrySnapshotResponseSchema.safeParse({
				...createValidSnapshotResponse(),
				upstreamTrends: [
					{
						...createValidUpstreamTrend(),
						rangeDays: 1,
					},
				],
			}).success,
		).toBe(false);

		const invalidEnumSamples: Array<Record<string, unknown>> = [
			{ river: "parana" },
			{ country: "BR" },
			{ agency: "snih" },
			{ scaleSystem: "IGN" },
			{ role: "downstream" },
			{ syncStatus: "degraded" },
		];
		for (const badField of invalidEnumSamples) {
			expect(
				hydrometryStationSnapshotSchema.safeParse({
					...createValidStationSnapshot(),
					...badField,
				}).success,
			).toBe(false);
		}

		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...createValidStationSnapshot(),
				reading: {
					...createValidStationSnapshot().reading!,
					floodStatus: "warning",
				},
			}).success,
		).toBe(false);
		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...createValidStationSnapshot(),
				reading: {
					...createValidStationSnapshot().reading!,
					rawUnit: "ft",
				},
			}).success,
		).toBe(false);
		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...createValidStationSnapshot(),
				reading: {
					...createValidStationSnapshot().reading!,
					timePrecision: "hour",
				},
			}).success,
		).toBe(false);
		expect(
			hydrometrySnapshotResponseSchema.safeParse({
				...createValidSnapshotResponse(),
				upstreamTrends: [
					{
						...createValidUpstreamTrend(),
						trendDirection: "stable",
					},
				],
			}).success,
		).toBe(false);

		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					stations: [
						createValidStationSnapshot({ id: "dmh-asuncion" }),
						createValidStationSnapshot({ id: "dmh-asuncion" }),
					],
				}),
			).success,
		).toBe(false);
	});

	it("rejects whitespace-only identifiers/names and inverted thresholds on hydrometryReadingSchema without mutating valid strings", () => {
		const validCatalogEntry = getStationCatalogEntry("dmh-asuncion")!;
		for (const blank of ["", " ", "   ", "\t\n"]) {
			expect(
				stationCatalogEntrySchema.safeParse({
					...validCatalogEntry,
					id: blank,
				}).success,
			).toBe(false);
			expect(
				stationCatalogEntrySchema.safeParse({
					...validCatalogEntry,
					name: blank,
				}).success,
			).toBe(false);
			expect(
				stationCatalogEntrySchema.safeParse({
					...validCatalogEntry,
					externalRef: blank,
				}).success,
			).toBe(false);

			expect(
				hydrometryStationSnapshotSchema.safeParse(
					createValidStationSnapshot({ id: blank }),
				).success,
			).toBe(false);
			expect(
				hydrometryStationSnapshotSchema.safeParse(
					createValidStationSnapshot({ name: blank }),
				).success,
			).toBe(false);

			expect(
				hydrometryUpstreamTrendSchema.safeParse(
					createValidUpstreamTrend({ stationId: blank }),
				).success,
			).toBe(false);
			expect(
				hydrometryUpstreamTrendSchema.safeParse(
					createValidUpstreamTrend({ stationName: blank }),
				).success,
			).toBe(false);
		}

		const paddedValidStation = hydrometryStationSnapshotSchema.parse(
			createValidStationSnapshot({ name: "  Puerto Pilcomayo (RHN-SAT)  " }),
		);
		expect(paddedValidStation.name).toBe("  Puerto Pilcomayo (RHN-SAT)  ");

		const baseReading = createValidStationSnapshot().reading!;
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				lowWaterLevelMeters: 7.11,
				alertLevelMeters: 7.11,
			}).success,
		).toBe(false);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				lowWaterLevelMeters: 7.5,
				alertLevelMeters: 7.11,
			}).success,
		).toBe(false);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				alertLevelMeters: 7.76,
				evacuationLevelMeters: 7.76,
			}).success,
		).toBe(false);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				alertLevelMeters: 8.2,
				evacuationLevelMeters: 7.76,
			}).success,
		).toBe(false);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				lowWaterLevelMeters: 8.0,
				alertLevelMeters: null,
				evacuationLevelMeters: 7.76,
			}).success,
		).toBe(false);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				lowWaterLevelMeters: null,
				alertLevelMeters: 5.5,
				evacuationLevelMeters: 6.5,
			}).success,
		).toBe(true);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				qualityWarning: "suspicious_jump",
			}).success,
		).toBe(true);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				qualityWarning: null,
			}).success,
		).toBe(true);
		expect(
			hydrometryReadingSchema.safeParse({
				...baseReading,
				qualityWarning: "unknown_warning",
			}).success,
		).toBe(false);
	});
});

describe("Suite 4 — upstreamTrends max-1-per-river enforcement", () => {
	it("accepts 0, 1, or 2 upstreamTrends with distinct rivers", () => {
		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({ upstreamTrends: [] }),
			).success,
		).toBe(true);
		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					upstreamTrends: [createValidUpstreamTrend({ river: "pilcomayo" })],
				}),
			).success,
		).toBe(true);
		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					upstreamTrends: [
						createValidUpstreamTrend({ river: "pilcomayo" }),
						createValidUpstreamTrend({
							river: "paraguay",
							stationId: "dmh-concepcion",
							stationName: "Concepción (Upstream Paraguay)",
						}),
					],
				}),
			).success,
		).toBe(true);
	});

	it("rejects duplicate rivers or more than 2 upstreamTrends entries", () => {
		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					upstreamTrends: [
						createValidUpstreamTrend({
							river: "pilcomayo",
							stationId: "ina-mision-la-paz",
						}),
						createValidUpstreamTrend({
							river: "pilcomayo",
							stationId: "dmh-pozo-hondo",
						}),
					],
				}),
			).success,
		).toBe(false);

		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					upstreamTrends: [
						createValidUpstreamTrend({
							river: "paraguay",
							stationId: "dmh-concepcion",
						}),
						createValidUpstreamTrend({
							river: "paraguay",
							stationId: "dmh-vallemi",
						}),
					],
				}),
			).success,
		).toBe(false);

		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					upstreamTrends: [
						createValidUpstreamTrend({ river: "pilcomayo" }),
						createValidUpstreamTrend({
							river: "paraguay",
							stationId: "dmh-concepcion",
						}),
						createValidUpstreamTrend({
							river: "paraguay",
							stationId: "dmh-pilar",
						}),
					],
				}),
			).success,
		).toBe(false);
	});

	it("rejects duplicate reference level ids and unknown reference stationIds", () => {
		const validMark = createValidSnapshotResponse().referenceLevels[0];

		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					referenceLevels: [validMark, validMark],
				}),
			).success,
		).toBe(false);

		expect(
			hydrometrySnapshotResponseSchema.safeParse(
				createValidSnapshotResponse({
					referenceLevels: [
						{ ...validMark, id: "unknown-station-mark", stationId: "ina-missing" },
					],
				}),
			).success,
		).toBe(false);
	});

	it("accepts undated structural reference levels with peakObservedAt null", () => {
		const snapshot = createValidSnapshotResponse({
			referenceLevels: [
				{
					id: "puerto-pilcomayo-pna-defensa",
					stationId: "ina-puerto-pilcomayo-pna",
					label: "Altura de la defensa",
					levelMeters: 10.4,
					peakObservedAt: null,
					source: "Defensa costera de Clorinda (escala PNA)",
				},
			],
		});

		const parsed = hydrometrySnapshotResponseSchema.safeParse(snapshot);
		expect(parsed.success).toBe(true);
		if (parsed.success) {
			expect(parsed.data.referenceLevels[0].peakObservedAt).toBeNull();
		}
	});
});

describe("Suite 5 — R4 prohibition & src/shared/api.ts re-export verification", () => {
	it("re-exports identical hydrometry contracts and helpers from src/shared/api.ts", () => {
		expect(apiModule.hydrometrySnapshotResponseSchema).toBe(
			hydrometryModule.hydrometrySnapshotResponseSchema,
		);
		expect(apiModule.STATION_CATALOG).toBe(hydrometryModule.STATION_CATALOG);
		expect(apiModule.STATION_CATALOG_BY_ID).toBe(
			hydrometryModule.STATION_CATALOG_BY_ID,
		);
		expect(apiModule.computeTrendDirection).toBe(
			hydrometryModule.computeTrendDirection,
		);
		expect(apiModule.isCoordinateWithinBounds).toBe(
			hydrometryModule.isCoordinateWithinBounds,
		);
		expect(apiModule.getStationCatalogEntry).toBe(
			hydrometryModule.getStationCatalogEntry,
		);
		expect(apiModule.getReferenceStations).toBe(
			hydrometryModule.getReferenceStations,
		);
		expect(apiModule.getUpstreamStationForRiver).toBe(
			hydrometryModule.getUpstreamStationForRiver,
		);
	});

	it("exposes zero filter, history, or pagination exports and rejects extra query/filter keys via strictObject", () => {
		const forbiddenExportPattern =
			/filter|history|historical|query|dateRange|startDate|endDate|cursor|offset|limit/i;

		const hydrometryKeys = new Set(Object.keys(hydrometryModule));
		for (const key of hydrometryKeys) {
			expect(key).not.toMatch(forbiddenExportPattern);
		}
		// R4 scopes to hydrometry exports; other modules (e.g. pumping-stations
		// status history) legitimately expose history contracts via the barrel.
		for (const key of Object.keys(apiModule)) {
			if (hydrometryKeys.has(key)) {
				expect(key).not.toMatch(forbiddenExportPattern);
			}
		}

		expect(
			hydrometrySnapshotResponseSchema.safeParse({
				...createValidSnapshotResponse(),
				filters: { river: "pilcomayo" },
			}).success,
		).toBe(false);
		expect(
			hydrometrySnapshotResponseSchema.safeParse({
				...createValidSnapshotResponse(),
				startDate: "2026-12-01T00:00:00.000Z",
				endDate: "2026-12-13T00:00:00.000Z",
			}).success,
		).toBe(false);
		expect(
			hydrometryStationSnapshotSchema.safeParse({
				...createValidStationSnapshot(),
				history: [],
			}).success,
		).toBe(false);
	});
});
