import { z } from "zod";

export const RIVER_IDS = ["pilcomayo", "paraguay"] as const;
export const riverIdSchema = z.enum(RIVER_IDS);
export type RiverId = z.infer<typeof riverIdSchema>;

export const COUNTRY_CODES = ["AR", "PY"] as const;
export const countryCodeSchema = z.enum(COUNTRY_CODES);
export type CountryCode = z.infer<typeof countryCodeSchema>;

export const AGENCY_IDS = ["ina_alerta5", "pna", "dmh_py"] as const;
export const agencyIdSchema = z.enum(AGENCY_IDS);
export type AgencyId = z.infer<typeof agencyIdSchema>;

export const SCALE_SYSTEMS = [
	"INA_RHN_SAT_ZERO",
	"PNA_PORT_ZERO",
	"DMH_ANNP_ZERO",
] as const;
export const scaleSystemSchema = z.enum(SCALE_SYSTEMS);
export type ScaleSystem = z.infer<typeof scaleSystemSchema>;

export const STATION_ROLES = ["reference", "upstream"] as const;
export const stationRoleSchema = z.enum(STATION_ROLES);
export type StationRole = z.infer<typeof stationRoleSchema>;

export const FLOOD_STATUSES = [
	"normal",
	"low",
	"alert",
	"evacuation",
	"unknown",
] as const;
export const floodStatusSchema = z.enum(FLOOD_STATUSES);
export type FloodStatus = z.infer<typeof floodStatusSchema>;

export const TREND_DIRECTIONS = ["rising", "falling", "steady"] as const;
export const trendDirectionSchema = z.enum(TREND_DIRECTIONS);
export type TrendDirection = z.infer<typeof trendDirectionSchema>;

export const RAW_UNITS = ["m", "cm"] as const;
export const rawUnitSchema = z.enum(RAW_UNITS);
export type RawUnit = z.infer<typeof rawUnitSchema>;

export const TIME_PRECISIONS = ["instant", "day"] as const;
export const timePrecisionSchema = z.enum(TIME_PRECISIONS);
export type TimePrecision = z.infer<typeof timePrecisionSchema>;

export const HYDROMETRY_QUALITY_WARNINGS = ["suspicious_jump"] as const;
export const hydrometryQualityWarningSchema = z.enum(
	HYDROMETRY_QUALITY_WARNINGS,
);
export type HydrometryQualityWarning = z.infer<
	typeof hydrometryQualityWarningSchema
>;

export const STATION_SYNC_STATUSES = [
	"ok",
	"stale",
	"error",
	"pending",
] as const;
export const stationSyncStatusSchema = z.enum(STATION_SYNC_STATUSES);
export type StationSyncStatus = z.infer<typeof stationSyncStatusSchema>;

export const UPSTREAM_TREND_RANGE_DAYS = 7 as const;
export const TREND_STEADY_DEADBAND_METERS = 0.05;

export function computeTrendDirection(deltaMeters: number): TrendDirection {
	if (!Number.isFinite(deltaMeters)) {
		throw new RangeError("deltaMeters must be a finite number");
	}
	if (Math.abs(deltaMeters) < TREND_STEADY_DEADBAND_METERS) {
		return "steady";
	}
	return deltaMeters > 0 ? "rising" : "falling";
}

export type LonLatBounds = readonly [
	readonly [number, number],
	readonly [number, number],
];

export function isCoordinateWithinBounds(
	coordinates: readonly [number, number],
	bounds: LonLatBounds,
): boolean {
	const [lng, lat] = coordinates;
	const [[west, south], [east, north]] = bounds;
	return lng >= west && lng <= east && lat >= south && lat <= north;
}

export const isoUtcDatetimeSchema = z.iso.datetime();

const nonBlankStringSchema = z
	.string()
	.min(1)
	.refine((value) => value.trim().length > 0, {
		message: "String must not be blank or whitespace-only",
	});

export const coordinatesSchema = z.tuple([
	z.number().finite().min(-180).max(180),
	z.number().finite().min(-90).max(90),
]);
export type Coordinates = z.infer<typeof coordinatesSchema>;

function validateThresholdOrdering(
	thresholds: {
		lowWaterLevelMeters: number | null;
		alertLevelMeters: number | null;
		evacuationLevelMeters: number | null;
	},
	ctx: z.RefinementCtx,
): void {
	if (
		thresholds.lowWaterLevelMeters !== null &&
		thresholds.alertLevelMeters !== null &&
		thresholds.lowWaterLevelMeters >= thresholds.alertLevelMeters
	) {
		ctx.addIssue({
			code: "custom",
			path: ["lowWaterLevelMeters"],
			message: "lowWaterLevelMeters must be less than alertLevelMeters",
		});
	}

	if (
		thresholds.alertLevelMeters !== null &&
		thresholds.evacuationLevelMeters !== null &&
		thresholds.alertLevelMeters >= thresholds.evacuationLevelMeters
	) {
		ctx.addIssue({
			code: "custom",
			path: ["alertLevelMeters"],
			message: "alertLevelMeters must be less than evacuationLevelMeters",
		});
	}

	if (
		thresholds.lowWaterLevelMeters !== null &&
		thresholds.evacuationLevelMeters !== null &&
		thresholds.lowWaterLevelMeters >= thresholds.evacuationLevelMeters
	) {
		ctx.addIssue({
			code: "custom",
			path: ["lowWaterLevelMeters"],
			message: "lowWaterLevelMeters must be less than evacuationLevelMeters",
		});
	}
}

function validateProxyFields(
	entry: {
		id: string;
		isProxied: boolean;
		proxySourceStationId: string | null;
		proxyNote: string | null;
	},
	ctx: z.RefinementCtx,
): void {
	if (entry.isProxied) {
		if (
			entry.proxySourceStationId === null ||
			entry.proxySourceStationId.trim().length === 0
		) {
			ctx.addIssue({
				code: "custom",
				path: ["proxySourceStationId"],
				message: "Proxied stations require a non-empty proxySourceStationId",
			});
		} else if (entry.proxySourceStationId === entry.id) {
			ctx.addIssue({
				code: "custom",
				path: ["proxySourceStationId"],
				message: "Proxied station cannot reference itself",
			});
		}

		if (entry.proxyNote === null || entry.proxyNote.trim().length === 0) {
			ctx.addIssue({
				code: "custom",
				path: ["proxyNote"],
				message: "Proxied stations require a non-empty proxyNote",
			});
		}
		return;
	}

	if (entry.proxySourceStationId !== null) {
		ctx.addIssue({
			code: "custom",
			path: ["proxySourceStationId"],
			message: "Non-proxied stations must set proxySourceStationId to null",
		});
	}

	if (entry.proxyNote !== null) {
		ctx.addIssue({
			code: "custom",
			path: ["proxyNote"],
			message: "Non-proxied stations must set proxyNote to null",
		});
	}
}

export const stationCatalogEntrySchema = z
	.strictObject({
		id: nonBlankStringSchema,
		name: nonBlankStringSchema,
		river: riverIdSchema,
		country: countryCodeSchema,
		agency: agencyIdSchema,
		role: stationRoleSchema,
		coordinates: coordinatesSchema,
		scaleSystem: scaleSystemSchema,
		externalRef: nonBlankStringSchema,
		isProxied: z.boolean(),
		proxySourceStationId: z.string().min(1).nullable(),
		proxyNote: z.string().min(1).nullable(),
		alertLevelMeters: z.number().finite().nullable(),
		evacuationLevelMeters: z.number().finite().nullable(),
		lowWaterLevelMeters: z.number().finite().nullable(),
		required: z.boolean(),
	})
	.superRefine((entry, ctx) => {
		validateProxyFields(entry, ctx);
		validateThresholdOrdering(entry, ctx);
	});
export type StationCatalogEntry = z.infer<typeof stationCatalogEntrySchema>;
export type ReadonlyStationCatalogEntry = Readonly<
	Omit<StationCatalogEntry, "coordinates">
> & {
	readonly coordinates: readonly [number, number];
};

export const stationCatalogSchema = z
	.array(stationCatalogEntrySchema)
	.superRefine((entries, ctx) => {
		const entriesById = new Map<string, StationCatalogEntry>();
		const upstreamRivers = new Set<RiverId>();

		entries.forEach((entry, index) => {
			if (entriesById.has(entry.id)) {
				ctx.addIssue({
					code: "custom",
					path: [index, "id"],
					message: `Duplicate station id: ${entry.id}`,
				});
			} else {
				entriesById.set(entry.id, entry);
			}

			if (entry.role === "upstream") {
				if (upstreamRivers.has(entry.river)) {
					ctx.addIssue({
						code: "custom",
						path: [index, "role"],
						message: `At most one upstream station is allowed per river (${entry.river})`,
					});
				} else {
					upstreamRivers.add(entry.river);
				}
			}
		});

		entries.forEach((entry, index) => {
			if (entry.proxySourceStationId !== null) {
				const target = entriesById.get(entry.proxySourceStationId);
				if (!target) {
					ctx.addIssue({
						code: "custom",
						path: [index, "proxySourceStationId"],
						message: `Unknown proxySourceStationId: ${entry.proxySourceStationId}`,
					});
				} else if (target.isProxied) {
					ctx.addIssue({
						code: "custom",
						path: [index, "proxySourceStationId"],
						message: `proxySourceStationId cannot reference another proxied station (${entry.proxySourceStationId})`,
					});
				}
			}
		});
	});
export type StationCatalog = z.infer<typeof stationCatalogSchema>;

function freezeStationCatalogEntry(
	entry: StationCatalogEntry,
): ReadonlyStationCatalogEntry {
	return Object.freeze({
		...entry,
		coordinates: Object.freeze([...entry.coordinates]) as readonly [
			number,
			number,
		],
	});
}

export const STATION_CATALOG: readonly ReadonlyStationCatalogEntry[] =
	Object.freeze(
		stationCatalogSchema
			.parse([
		{
			id: "ina-puerto-pilcomayo-sat",
			name: "Puerto Pilcomayo (RHN-SAT)",
			river: "paraguay",
			country: "AR",
			agency: "ina_alerta5",
			role: "reference",
			coordinates: [-57.650278, -25.371944],
			scaleSystem: "INA_RHN_SAT_ZERO",
			externalRef: "6950",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: 4.16,
			alertLevelMeters: 7.11,
			evacuationLevelMeters: 7.76,
			required: true,
		},
		{
			id: "ina-puerto-pilcomayo-pna",
			name: "Puerto Pilcomayo (Escala PNA)",
			river: "paraguay",
			country: "AR",
			agency: "ina_alerta5",
			role: "reference",
			coordinates: [-57.65, -25.366667],
			scaleSystem: "PNA_PORT_ZERO",
			externalRef: "55",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: 1.4,
			alertLevelMeters: 5.35,
			evacuationLevelMeters: 6.0,
			required: true,
		},
		{
			id: "dmh-asuncion",
			name: "Asunción",
			river: "paraguay",
			country: "PY",
			agency: "dmh_py",
			role: "reference",
			coordinates: [-57.64869, -25.27207],
			scaleSystem: "DMH_ANNP_ZERO",
			externalRef: "2000086218",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: 1.0,
			alertLevelMeters: 4.5,
			evacuationLevelMeters: 5.5,
			required: true,
		},
		{
			id: "dmh-remanso",
			name: "Puente Remanso (Correlated via Asunción)",
			river: "paraguay",
			country: "PY",
			agency: "dmh_py",
			role: "reference",
			coordinates: [-57.54618, -25.18448],
			scaleSystem: "DMH_ANNP_ZERO",
			externalRef: "2000086218",
			isProxied: true,
			proxySourceStationId: "dmh-asuncion",
			proxyNote:
				"No independent public hydrometric gauge exists at Puente Remanso; officially correlated to DMH Asunción (ANNP scale, code 2000086218).",
			lowWaterLevelMeters: 1.0,
			alertLevelMeters: 4.5,
			evacuationLevelMeters: 5.5,
			required: true,
		},
		{
			id: "dmh-ita-enramada",
			name: "Itá Enramada",
			river: "paraguay",
			country: "PY",
			agency: "dmh_py",
			role: "reference",
			coordinates: [-57.64, -25.356111],
			scaleSystem: "DMH_ANNP_ZERO",
			externalRef: "2000086219",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: null,
			alertLevelMeters: null,
			evacuationLevelMeters: null,
			required: false,
		},
		{
			id: "dmh-villeta",
			name: "Villeta",
			river: "paraguay",
			country: "PY",
			agency: "dmh_py",
			role: "reference",
			coordinates: [-57.570908, -25.513139],
			scaleSystem: "DMH_ANNP_ZERO",
			externalRef: "2000086211",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: 1.25,
			alertLevelMeters: 5.5,
			evacuationLevelMeters: 7.5,
			required: false,
		},
		{
			id: "ina-formosa-sat",
			name: "Puerto Formosa",
			river: "paraguay",
			country: "AR",
			agency: "ina_alerta5",
			role: "reference",
			coordinates: [-58.161944, -26.183056],
			scaleSystem: "INA_RHN_SAT_ZERO",
			externalRef: "6951",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: 1.6,
			alertLevelMeters: 7.8,
			evacuationLevelMeters: 8.3,
			required: false,
		},
		{
			id: "ina-villa-guemes",
			name: "Villa Gral. Güemes",
			river: "pilcomayo",
			country: "AR",
			agency: "ina_alerta5",
			role: "reference",
			coordinates: [-59.499722, -24.746944],
			scaleSystem: "INA_RHN_SAT_ZERO",
			externalRef: "33396",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: null,
			alertLevelMeters: null,
			evacuationLevelMeters: null,
			required: false,
		},
		{
			id: "ina-mision-la-paz",
			name: "Misión La Paz (Upstream Pilcomayo)",
			river: "pilcomayo",
			country: "AR",
			agency: "ina_alerta5",
			role: "upstream",
			coordinates: [-62.523611, -22.3775],
			scaleSystem: "INA_RHN_SAT_ZERO",
			externalRef: "32025",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: null,
			alertLevelMeters: 5.5,
			evacuationLevelMeters: 6.5,
			required: true,
		},
		{
			id: "dmh-concepcion",
			name: "Concepción (Upstream Paraguay)",
			river: "paraguay",
			country: "PY",
			agency: "dmh_py",
			role: "upstream",
			coordinates: [-57.4439, -23.45766],
			scaleSystem: "DMH_ANNP_ZERO",
			externalRef: "2000086134",
			isProxied: false,
			proxySourceStationId: null,
			proxyNote: null,
			lowWaterLevelMeters: 1.56,
			alertLevelMeters: 6.0,
			evacuationLevelMeters: 7.0,
			required: true,
		},
		])
			.map(freezeStationCatalogEntry),
	);

function createReadonlyCatalogMap(
	entries: readonly ReadonlyStationCatalogEntry[],
): ReadonlyMap<string, ReadonlyStationCatalogEntry> {
	const map = new Map<string, ReadonlyStationCatalogEntry>(
		entries.map((entry) => [entry.id, entry]),
	);
	const rejectMutation = (): never => {
		throw new TypeError("STATION_CATALOG_BY_ID is read-only");
	};
	Object.defineProperties(map, {
		set: {
			value: rejectMutation,
			writable: false,
			configurable: false,
			enumerable: false,
		},
		delete: {
			value: rejectMutation,
			writable: false,
			configurable: false,
			enumerable: false,
		},
		clear: {
			value: rejectMutation,
			writable: false,
			configurable: false,
			enumerable: false,
		},
	});
	return Object.freeze(map);
}

export const STATION_CATALOG_BY_ID: ReadonlyMap<
	string,
	ReadonlyStationCatalogEntry
> = createReadonlyCatalogMap(STATION_CATALOG);

const REFERENCE_STATIONS: readonly ReadonlyStationCatalogEntry[] =
	Object.freeze(STATION_CATALOG.filter((entry) => entry.role === "reference"));

export function getStationCatalogEntry(
	stationId: string,
): ReadonlyStationCatalogEntry | undefined {
	return STATION_CATALOG_BY_ID.get(stationId);
}

export function getReferenceStations(): readonly ReadonlyStationCatalogEntry[] {
	return REFERENCE_STATIONS;
}

export function getUpstreamStationForRiver(
	river: RiverId,
): ReadonlyStationCatalogEntry | undefined {
	return STATION_CATALOG.find(
		(entry) => entry.role === "upstream" && entry.river === river,
	);
}

export const hydrometryReadingSchema = z
	.strictObject({
		levelMeters: z.number().finite(),
		rawValue: z.number().finite(),
		rawUnit: rawUnitSchema,
		dailyDeltaMeters: z.number().finite().nullable(),
		deltaPeriodHours: z.number().int().positive().nullable().optional(),
		qualityWarning: hydrometryQualityWarningSchema.nullable().optional(),
		floodStatus: floodStatusSchema,
		alertMarginMeters: z.number().finite().nullable(),
		alertLevelMeters: z.number().finite().nullable(),
		evacuationLevelMeters: z.number().finite().nullable(),
		lowWaterLevelMeters: z.number().finite().nullable(),
		observedAt: isoUtcDatetimeSchema,
		fetchedAt: isoUtcDatetimeSchema,
		timePrecision: timePrecisionSchema,
	})
	.superRefine((reading, ctx) => {
		validateThresholdOrdering(reading, ctx);
	});
export type HydrometryReading = z.infer<typeof hydrometryReadingSchema>;

export const hydrometryStationSnapshotSchema = z
	.strictObject({
		id: nonBlankStringSchema,
		name: nonBlankStringSchema,
		river: riverIdSchema,
		country: countryCodeSchema,
		agency: agencyIdSchema,
		role: stationRoleSchema,
		coordinates: coordinatesSchema,
		scaleSystem: scaleSystemSchema,
		isProxied: z.boolean(),
		proxySourceStationId: z.string().min(1).nullable(),
		proxyNote: z.string().min(1).nullable(),
		reading: hydrometryReadingSchema.nullable(),
		syncStatus: stationSyncStatusSchema,
		lastError: z.string().nullable(),
	})
	.superRefine((station, ctx) => {
		validateProxyFields(station, ctx);
	});
export type HydrometryStationSnapshot = z.infer<
	typeof hydrometryStationSnapshotSchema
>;

export const hydrometryTrendPointSchema = z.strictObject({
	observedAt: isoUtcDatetimeSchema,
	levelMeters: z.number().finite(),
});
export type HydrometryTrendPoint = z.infer<typeof hydrometryTrendPointSchema>;

export const hydrometryUpstreamTrendSchema = z.strictObject({
	river: riverIdSchema,
	stationId: nonBlankStringSchema,
	stationName: nonBlankStringSchema,
	country: countryCodeSchema,
	agency: agencyIdSchema,
	coordinates: coordinatesSchema,
	scaleSystem: scaleSystemSchema,
	rangeDays: z.literal(UPSTREAM_TREND_RANGE_DAYS),
	latestLevelMeters: z.number().finite().nullable(),
	earliestLevelMeters: z.number().finite().nullable(),
	deltaMeters: z.number().finite().nullable(),
	trendDirection: trendDirectionSchema.nullable(),
	floodRiseApproaching: z.boolean(),
	alertLevelMeters: z.number().finite().nullable(),
	evacuationLevelMeters: z.number().finite().nullable(),
	points: z.array(hydrometryTrendPointSchema),
});
export type HydrometryUpstreamTrend = z.infer<
	typeof hydrometryUpstreamTrendSchema
>;

export const hydrometryReferenceLevelSchema = z.strictObject({
	id: nonBlankStringSchema,
	stationId: nonBlankStringSchema,
	label: nonBlankStringSchema,
	levelMeters: z.number().finite(),
	peakObservedAt: isoUtcDatetimeSchema,
	source: nonBlankStringSchema,
});
export type HydrometryReferenceLevel = z.infer<
	typeof hydrometryReferenceLevelSchema
>;

export const hydrometrySnapshotResponseSchema = z
	.strictObject({
		generatedAt: isoUtcDatetimeSchema,
		lastSyncAt: isoUtcDatetimeSchema.nullable(),
		lastSuccessfulSyncAt: isoUtcDatetimeSchema.nullable(),
		stations: z.array(hydrometryStationSnapshotSchema),
		upstreamTrends: z
			.array(hydrometryUpstreamTrendSchema)
			.max(RIVER_IDS.length),
		referenceLevels: z.array(hydrometryReferenceLevelSchema).default([]),
	})
	.superRefine((snapshot, ctx) => {
		const seenStationIds = new Set<string>();
		snapshot.stations.forEach((station, index) => {
			if (seenStationIds.has(station.id)) {
				ctx.addIssue({
					code: "custom",
					path: ["stations", index, "id"],
					message: `Duplicate station id in snapshot: ${station.id}`,
				});
			} else {
				seenStationIds.add(station.id);
			}
		});

		const seenTrendRivers = new Set<RiverId>();
		snapshot.upstreamTrends.forEach((trend, index) => {
			if (seenTrendRivers.has(trend.river)) {
				ctx.addIssue({
					code: "custom",
					path: ["upstreamTrends", index, "river"],
					message: `At most one upstream trend is allowed per river (${trend.river})`,
				});
			} else {
				seenTrendRivers.add(trend.river);
			}
		});

		const seenReferenceIds = new Set<string>();
		snapshot.referenceLevels.forEach((reference, index) => {
			if (seenReferenceIds.has(reference.id)) {
				ctx.addIssue({
					code: "custom",
					path: ["referenceLevels", index, "id"],
					message: `Duplicate reference level id in snapshot: ${reference.id}`,
				});
			} else {
				seenReferenceIds.add(reference.id);
			}
			if (!STATION_CATALOG_BY_ID.has(reference.stationId)) {
				ctx.addIssue({
					code: "custom",
					path: ["referenceLevels", index, "stationId"],
					message: `Unknown stationId in reference level: ${reference.stationId}`,
				});
			}
		});
	});
export type HydrometrySnapshotResponse = z.infer<
	typeof hydrometrySnapshotResponseSchema
>;
