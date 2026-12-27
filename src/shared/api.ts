import { z } from "zod";

export const validationIssueSchema = z.object({
	path: z.string(),
	message: z.string(),
});

export type ValidationIssue = z.infer<typeof validationIssueSchema>;

export const apiErrorCodeSchema = z.enum([
	"captcha_required",
	"captcha_failed",
	"captcha_unavailable",
	"rate_limited",
	"limit_reached",
	"marker_not_owned",
	"marker_in_review",
	"operator_auth_required",
]);

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export const apiErrorResponseSchema = z.object({
	error: z.string(),
	path: z.string().optional(),
	code: apiErrorCodeSchema.optional(),
	retryAfterSeconds: z.number().int().positive().optional(),
	issues: z.array(validationIssueSchema).optional(),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export const healthResponseSchema = z.object({
	status: z.literal("ok"),
	timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const helloResponseSchema = z.object({
	message: z.string(),
});

export type HelloResponse = z.infer<typeof helloResponseSchema>;

export const systemSettingResponseSchema = z.object({
	key: z.string(),
	value: z.string(),
	updatedAt: z.iso.datetime(),
});

export type SystemSettingResponse = z.infer<typeof systemSettingResponseSchema>;

export {
	AGENCY_IDS,
	agencyIdSchema,
	computeTrendDirection,
	coordinatesSchema,
	COUNTRY_CODES,
	countryCodeSchema,
	FLOOD_STATUSES,
	floodStatusSchema,
	getReferenceStations,
	getStationCatalogEntry,
	getUpstreamStationForRiver,
	HYDROMETRY_QUALITY_WARNINGS,
	hydrometryQualityWarningSchema,
	hydrometryReadingSchema,
	hydrometryReferenceLevelSchema,
	hydrometrySnapshotResponseSchema,
	hydrometryStationSnapshotSchema,
	hydrometryTrendPointSchema,
	hydrometryUpstreamTrendSchema,
	isCoordinateWithinBounds,
	isoUtcDatetimeSchema,
	RAW_UNITS,
	rawUnitSchema,
	RIVER_IDS,
	riverIdSchema,
	SCALE_SYSTEMS,
	scaleSystemSchema,
	STATION_CATALOG,
	STATION_CATALOG_BY_ID,
	STATION_ROLES,
	STATION_SYNC_STATUSES,
	stationCatalogEntrySchema,
	stationCatalogSchema,
	stationRoleSchema,
	stationSyncStatusSchema,
	TIME_PRECISIONS,
	timePrecisionSchema,
	TREND_DIRECTIONS,
	TREND_STEADY_DEADBAND_METERS,
	trendDirectionSchema,
	UPSTREAM_TREND_RANGE_DAYS,
} from "./hydrometry";

export type {
	AgencyId,
	Coordinates,
	CountryCode,
	FloodStatus,
	HydrometryQualityWarning,
	HydrometryReading,
	HydrometryReferenceLevel,
	HydrometrySnapshotResponse,
	HydrometryStationSnapshot,
	HydrometryTrendPoint,
	HydrometryUpstreamTrend,
	LonLatBounds,
	RawUnit,
	ReadonlyStationCatalogEntry,
	RiverId,
	ScaleSystem,
	StationCatalog,
	StationCatalogEntry,
	StationRole,
	StationSyncStatus,
	TimePrecision,
	TrendDirection,
} from "./hydrometry";

export * from "./markers";
export * from "./media";
export * from "./notifications";
export * from "./pumping-stations";
export * from "./sentinel";
export * from "./weather";
