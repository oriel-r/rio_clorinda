import { z } from "zod";

export const SENTINEL_SENSORS = ["sentinel-2", "sentinel-1"] as const;
export type SentinelSensor = (typeof SENTINEL_SENSORS)[number];

export const sentinelSensorSchema = z.enum(SENTINEL_SENSORS);

export const SENTINEL_SYNC_STATUSES = [
	"ok",
	"error",
	"pending",
	"unconfigured",
] as const;
export type SentinelSyncStatus = (typeof SENTINEL_SYNC_STATUSES)[number];

export const sentinelSyncStatusSchema = z.enum(SENTINEL_SYNC_STATUSES);

export const SENTINEL_MAX_CLOUD_COVER_PCT = 35;
export const SENTINEL_RETENTION_DAYS = 60;
export const SENTINEL_DEFAULT_OPACITY = 0.72;
export const SENTINEL_MIN_OPACITY = 0.2;
export const SENTINEL_MAX_OPACITY = 1;

// Mirrors CLORINDA_MAX_BOUNDS: [west, south, east, north].
export const SENTINEL_AOI_BOUNDS = [-57.86, -25.4, -57.52, -25.16] as const;
export const SENTINEL_IMAGE_WIDTH = 2400;
export const SENTINEL_IMAGE_HEIGHT = 1876;

export const sentinelBoundsSchema = z.tuple([
	z.number().min(-180).max(180),
	z.number().min(-90).max(90),
	z.number().min(-180).max(180),
	z.number().min(-90).max(90),
]);
export type SentinelBounds = z.infer<typeof sentinelBoundsSchema>;

const lngLatPairSchema = z.tuple([
	z.number().min(-180).max(180),
	z.number().min(-90).max(90),
]);

export const sentinelImageCoordinatesSchema = z.tuple([
	lngLatPairSchema,
	lngLatPairSchema,
	lngLatPairSchema,
	lngLatPairSchema,
]);
export type SentinelImageCoordinates = z.infer<
	typeof sentinelImageCoordinatesSchema
>;

export const SENTINEL_IMAGE_COORDINATES: SentinelImageCoordinates =
	boundsToImageCoordinates(SENTINEL_AOI_BOUNDS);

export function boundsToImageCoordinates(
	bounds: readonly [number, number, number, number],
): SentinelImageCoordinates {
	const [west, south, east, north] = bounds;
	return [
		[west, north],
		[east, north],
		[east, south],
		[west, south],
	];
}

export const sentinelScanIdParamSchema = z.object({
	id: z.string().regex(/^[a-zA-Z0-9._-]{3,128}$/),
});

export const sentinelScanSchema = z.object({
	id: z.string().min(1),
	sensor: sentinelSensorSchema,
	sceneId: z.string().min(1),
	capturedAt: z.iso.datetime(),
	cloudCoverPct: z.number().min(0).max(100).nullable(),
	imageUrl: z.string().min(1),
	width: z.number().int().positive(),
	height: z.number().int().positive(),
	bounds: sentinelBoundsSchema,
	isDemo: z.boolean().optional(),
});
export type SentinelScan = z.infer<typeof sentinelScanSchema>;

export const sentinelSensorSummarySchema = z.object({
	sensor: sentinelSensorSchema,
	syncStatus: sentinelSyncStatusSchema,
	lastAttemptAt: z.iso.datetime().nullable(),
	lastSuccessAt: z.iso.datetime().nullable(),
	latestScanId: z.string().nullable(),
	scans: z.array(sentinelScanSchema),
});
export type SentinelSensorSummary = z.infer<typeof sentinelSensorSummarySchema>;

export const sentinelSnapshotResponseSchema = z.object({
	generatedAt: z.iso.datetime(),
	configured: z.boolean(),
	demoMode: z.boolean(),
	retentionDays: z.number().int().positive(),
	maxCloudCoverPct: z.number().min(0).max(100),
	freshestSensor: sentinelSensorSchema.nullable(),
	sensors: z.object({
		"sentinel-2": sentinelSensorSummarySchema,
		"sentinel-1": sentinelSensorSummarySchema,
	}),
});
export type SentinelSnapshotResponse = z.infer<
	typeof sentinelSnapshotResponseSchema
>;

export const sentinelSyncResponseSchema = z.object({
	status: z.enum(["ok", "partial", "error"]),
	startedAt: z.iso.datetime(),
	completedAt: z.iso.datetime(),
	addedCount: z.number().int().nonnegative(),
	prunedCount: z.number().int().nonnegative(),
	sensorsProcessed: z.array(sentinelSensorSchema),
	errors: z.array(z.string()),
});
export type SentinelSyncResponse = z.infer<typeof sentinelSyncResponseSchema>;

export function pickFreshestSensor(scansBySensor: {
	"sentinel-2": ReadonlyArray<Pick<SentinelScan, "capturedAt">>;
	"sentinel-1": ReadonlyArray<Pick<SentinelScan, "capturedAt">>;
}): SentinelSensor | null {
	const s2Latest = scansBySensor["sentinel-2"][0]?.capturedAt ?? null;
	const s1Latest = scansBySensor["sentinel-1"][0]?.capturedAt ?? null;
	const s2Ms = s2Latest ? Date.parse(s2Latest) : Number.NaN;
	const s1Ms = s1Latest ? Date.parse(s1Latest) : Number.NaN;
	const hasS2 = Number.isFinite(s2Ms);
	const hasS1 = Number.isFinite(s1Ms);
	if (!hasS2 && !hasS1) {
		return null;
	}
	if (hasS2 && !hasS1) {
		return "sentinel-2";
	}
	if (hasS1 && !hasS2) {
		return "sentinel-1";
	}
	return s2Ms >= s1Ms ? "sentinel-2" : "sentinel-1";
}
