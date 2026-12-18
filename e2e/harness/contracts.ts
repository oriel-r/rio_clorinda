import { z } from "zod";
import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_BOUNDS,
	CLORINDA_MAX_ZOOM,
	CLORINDA_MIN_ZOOM,
} from "../../src/react-app/features/map/map.config";

export {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_BOUNDS,
	CLORINDA_MAX_ZOOM,
	CLORINDA_MIN_ZOOM,
};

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

export type LonLatBounds = readonly [
	readonly [number, number],
	readonly [number, number],
];

export function isCoordinateWithinBounds(
	coordinates: readonly [number, number],
	bounds: LonLatBounds = CLORINDA_MAX_BOUNDS,
): boolean {
	const [lng, lat] = coordinates;
	const [[west, south], [east, north]] = bounds;
	return lng >= west && lng <= east && lat >= south && lat <= north;
}

export function computeExpectedTrendDirection(
	deltaMeters: number,
): TrendDirection {
	if (Math.abs(deltaMeters) < TREND_STEADY_DEADBAND_METERS) {
		return "steady";
	}
	return deltaMeters > 0 ? "rising" : "falling";
}

export function classifyExpectedFloodStatus(
	levelMeters: number,
	thresholds: {
		lowWaterLevelMeters: number | null;
		alertLevelMeters: number | null;
		evacuationLevelMeters: number | null;
	},
): FloodStatus {
	if (
		thresholds.evacuationLevelMeters !== null &&
		levelMeters >= thresholds.evacuationLevelMeters
	) {
		return "evacuation";
	}
	if (
		thresholds.alertLevelMeters !== null &&
		levelMeters >= thresholds.alertLevelMeters
	) {
		return "alert";
	}
	if (
		thresholds.lowWaterLevelMeters !== null &&
		levelMeters <= thresholds.lowWaterLevelMeters
	) {
		return "low";
	}
	if (
		thresholds.lowWaterLevelMeters === null &&
		thresholds.alertLevelMeters === null &&
		thresholds.evacuationLevelMeters === null
	) {
		return "unknown";
	}
	return "normal";
}

export function computeExpectedAlertMargin(
	levelMeters: number,
	alertLevelMeters: number | null,
): number | null {
	if (alertLevelMeters === null) {
		return null;
	}
	return Math.round((levelMeters - alertLevelMeters) * 1000) / 1000;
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
		const seenIds = new Set<string>();
		for (let index = 0; index < snapshot.stations.length; index++) {
			const station = snapshot.stations[index];
			if (seenIds.has(station.id)) {
				ctx.addIssue({
					code: "custom",
					path: ["stations", index, "id"],
					message: `Duplicate station id: ${station.id}`,
				});
			}
			seenIds.add(station.id);
		}

		const seenRivers = new Set<RiverId>();
		for (let index = 0; index < snapshot.upstreamTrends.length; index++) {
			const trend = snapshot.upstreamTrends[index];
			if (seenRivers.has(trend.river)) {
				ctx.addIssue({
					code: "custom",
					path: ["upstreamTrends", index, "river"],
					message: `Duplicate upstream trend for river: ${trend.river}`,
				});
			}
			seenRivers.add(trend.river);
		}
	});
export type HydrometrySnapshotResponse = z.infer<
	typeof hydrometrySnapshotResponseSchema
>;

export const apiErrorResponseSchema = z.object({
	error: z.string(),
	path: z.string().optional(),
	issues: z
		.array(
			z.object({
				path: z.string(),
				message: z.string(),
			}),
		)
		.optional(),
});

export interface ExpectedStationSpec {
	readonly id: string;
	readonly name: string;
	readonly river: RiverId;
	readonly country: CountryCode;
	readonly agency: AgencyId;
	readonly role: StationRole;
	readonly coordinates: readonly [number, number];
	readonly scaleSystem: ScaleSystem;
	readonly externalRef: string;
	readonly isProxied: boolean;
	readonly proxySourceStationId: string | null;
	readonly lowWaterLevelMeters: number | null;
	readonly alertLevelMeters: number | null;
	readonly evacuationLevelMeters: number | null;
	readonly required: boolean;
	readonly inMaxBounds: boolean;
}

export const EXPECTED_STATION_CATALOG: readonly ExpectedStationSpec[] = [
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
		lowWaterLevelMeters: 4.16,
		alertLevelMeters: 7.11,
		evacuationLevelMeters: 7.76,
		required: true,
		inMaxBounds: true,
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
		lowWaterLevelMeters: 1.4,
		alertLevelMeters: 5.35,
		evacuationLevelMeters: 6.0,
		required: true,
		inMaxBounds: true,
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
		lowWaterLevelMeters: 1.0,
		alertLevelMeters: 4.5,
		evacuationLevelMeters: 5.5,
		required: true,
		inMaxBounds: true,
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
		lowWaterLevelMeters: 1.0,
		alertLevelMeters: 4.5,
		evacuationLevelMeters: 5.5,
		required: true,
		inMaxBounds: true,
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
		lowWaterLevelMeters: null,
		alertLevelMeters: null,
		evacuationLevelMeters: null,
		required: false,
		inMaxBounds: true,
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
		lowWaterLevelMeters: 1.25,
		alertLevelMeters: 5.5,
		evacuationLevelMeters: 7.5,
		required: false,
		inMaxBounds: false,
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
		lowWaterLevelMeters: 1.6,
		alertLevelMeters: 7.8,
		evacuationLevelMeters: 8.3,
		required: false,
		inMaxBounds: false,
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
		lowWaterLevelMeters: null,
		alertLevelMeters: null,
		evacuationLevelMeters: null,
		required: false,
		inMaxBounds: false,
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
		lowWaterLevelMeters: null,
		alertLevelMeters: 5.5,
		evacuationLevelMeters: 6.5,
		required: true,
		inMaxBounds: false,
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
		lowWaterLevelMeters: 1.56,
		alertLevelMeters: 6.0,
		evacuationLevelMeters: 7.0,
		required: true,
		inMaxBounds: false,
	},
];
