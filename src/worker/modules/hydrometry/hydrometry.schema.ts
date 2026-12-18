import {
	index,
	integer,
	primaryKey,
	real,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
	AGENCY_IDS,
	COUNTRY_CODES,
	FLOOD_STATUSES,
	HYDROMETRY_QUALITY_WARNINGS,
	RAW_UNITS,
	RIVER_IDS,
	SCALE_SYSTEMS,
	STATION_ROLES,
	STATION_SYNC_STATUSES,
	TIME_PRECISIONS,
} from "../../../shared/hydrometry";

export const HYDROMETRY_SYNC_TRIGGERS = ["cron", "manual"] as const;
export type HydrometrySyncTrigger = (typeof HYDROMETRY_SYNC_TRIGGERS)[number];

export const HYDROMETRY_SYNC_RUN_STATUSES = ["ok", "partial", "error"] as const;
export type HydrometrySyncRunStatus =
	(typeof HYDROMETRY_SYNC_RUN_STATUSES)[number];

export const hydrometryStations = sqliteTable(
	"hydrometry_stations",
	{
		id: text("id").primaryKey(),
		name: text("name").notNull(),
		river: text("river", { enum: RIVER_IDS }).notNull(),
		country: text("country", { enum: COUNTRY_CODES }).notNull(),
		agency: text("agency", { enum: AGENCY_IDS }).notNull(),
		role: text("role", { enum: STATION_ROLES }).notNull(),
		lng: real("lng").notNull(),
		lat: real("lat").notNull(),
		scaleSystem: text("scale_system", { enum: SCALE_SYSTEMS }).notNull(),
		externalRef: text("external_ref").notNull(),
		isProxied: integer("is_proxied", { mode: "boolean" })
			.notNull()
			.default(false),
		proxySourceStationId: text("proxy_source_station_id"),
		proxyNote: text("proxy_note"),
		levelMeters: real("level_meters"),
		rawValue: real("raw_value"),
		rawUnit: text("raw_unit", { enum: RAW_UNITS }),
		dailyDeltaMeters: real("daily_delta_meters"),
		deltaPeriodHours: integer("delta_period_hours"),
		qualityWarning: text("quality_warning", {
			enum: HYDROMETRY_QUALITY_WARNINGS,
		}),
		floodStatus: text("flood_status", { enum: FLOOD_STATUSES }),
		alertMarginMeters: real("alert_margin_meters"),
		alertLevelMeters: real("alert_level_meters"),
		evacuationLevelMeters: real("evacuation_level_meters"),
		lowWaterLevelMeters: real("low_water_level_meters"),
		observedAt: text("observed_at"),
		fetchedAt: text("fetched_at"),
		timePrecision: text("time_precision", { enum: TIME_PRECISIONS }),
		syncStatus: text("sync_status", { enum: STATION_SYNC_STATUSES })
			.notNull()
			.default("pending"),
		lastError: text("last_error"),
		updatedAt: text("updated_at").notNull(),
	},
	(table) => [
		index("hydrometry_stations_river_role_idx").on(table.river, table.role),
	],
);

export type HydrometryStationRow = typeof hydrometryStations.$inferSelect;
export type NewHydrometryStationRow = typeof hydrometryStations.$inferInsert;

export const hydrometryTrendPoints = sqliteTable(
	"hydrometry_trend_points",
	{
		stationId: text("station_id")
			.notNull()
			.references(() => hydrometryStations.id, { onDelete: "cascade" }),
		observedAt: text("observed_at").notNull(),
		levelMeters: real("level_meters").notNull(),
		timePrecision: text("time_precision", { enum: TIME_PRECISIONS })
			.notNull()
			.default("instant"),
		updatedAt: text("updated_at").notNull(),
	},
	(table) => [
		primaryKey({
			name: "hydrometry_trend_points_pk",
			columns: [table.stationId, table.observedAt],
		}),
		index("hydrometry_trend_points_observed_at_idx").on(table.observedAt),
	],
);

export type HydrometryTrendPointRow = typeof hydrometryTrendPoints.$inferSelect;
export type NewHydrometryTrendPointRow =
	typeof hydrometryTrendPoints.$inferInsert;

export const hydrometryReferenceLevels = sqliteTable(
	"hydrometry_reference_levels",
	{
		id: text("id").primaryKey(),
		stationId: text("station_id").notNull(),
		label: text("label").notNull(),
		levelMeters: real("level_meters").notNull(),
		peakObservedAt: text("peak_observed_at").notNull(),
		source: text("source").notNull(),
		updatedAt: text("updated_at").notNull(),
	},
	(table) => [
		index("hydrometry_reference_levels_station_id_idx").on(table.stationId),
		uniqueIndex("hydrometry_reference_levels_station_label_idx").on(
			table.stationId,
			table.label,
		),
	],
);

export type HydrometryReferenceLevelRow =
	typeof hydrometryReferenceLevels.$inferSelect;
export type NewHydrometryReferenceLevelRow =
	typeof hydrometryReferenceLevels.$inferInsert;

export const hydrometrySyncRuns = sqliteTable(
	"hydrometry_sync_runs",
	{
		id: integer("id").primaryKey(),
		trigger: text("trigger", { enum: HYDROMETRY_SYNC_TRIGGERS }).notNull(),
		status: text("status", { enum: HYDROMETRY_SYNC_RUN_STATUSES }).notNull(),
		succeededCount: integer("succeeded_count").notNull(),
		failedCount: integer("failed_count").notNull(),
		startedAt: text("started_at").notNull(),
		completedAt: text("completed_at").notNull(),
		errorSummary: text("error_summary"),
	},
	(table) => [
		index("hydrometry_sync_runs_completed_at_idx").on(table.completedAt),
		index("hydrometry_sync_runs_succeeded_completed_at_idx").on(
			table.succeededCount,
			table.completedAt,
		),
	],
);

export type HydrometrySyncRunRow = typeof hydrometrySyncRuns.$inferSelect;
export type NewHydrometrySyncRunRow = typeof hydrometrySyncRuns.$inferInsert;

export const hydrometrySourceState = sqliteTable(
	"hydrometry_source_state",
	{
		sourceId: text("source_id").primaryKey(),
		lastAttemptAt: text("last_attempt_at"),
		lastSuccessAt: text("last_success_at"),
		consecutiveFailures: integer("consecutive_failures").notNull().default(0),
		nextAttemptAt: text("next_attempt_at"),
		leaseOwner: text("lease_owner"),
		leaseExpiresAt: text("lease_expires_at"),
		updatedAt: text("updated_at").notNull(),
	},
	(table) => [index("hydrometry_source_state_next_attempt_idx").on(table.nextAttemptAt)],
);

export type HydrometrySourceStateRow =
	typeof hydrometrySourceState.$inferSelect;
export type NewHydrometrySourceStateRow =
	typeof hydrometrySourceState.$inferInsert;
