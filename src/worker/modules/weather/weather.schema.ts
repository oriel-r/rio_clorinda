import {
	index,
	integer,
	real,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";
import { COUNTRY_CODES } from "../../../shared/hydrometry";
import {
	RAIN_GAUGE_SOURCES,
	WEATHER_CITY_IDS,
	WEATHER_SYNC_STATUSES,
} from "../../../shared/weather";

export const WEATHER_SYNC_TRIGGERS = ["cron", "manual"] as const;
export type WeatherSyncTrigger = (typeof WEATHER_SYNC_TRIGGERS)[number];

export const WEATHER_SYNC_RUN_STATUSES = ["ok", "partial", "error"] as const;
export type WeatherSyncRunStatus = (typeof WEATHER_SYNC_RUN_STATUSES)[number];

export const weatherCities = sqliteTable("weather_cities", {
	id: text("id", { enum: WEATHER_CITY_IDS }).primaryKey(),
	name: text("name").notNull(),
	country: text("country", { enum: COUNTRY_CODES }).notNull(),
	lng: real("lng").notNull(),
	lat: real("lat").notNull(),
	openMeteoJson: text("open_meteo_json"),
	openMeteoFetchedAt: text("open_meteo_fetched_at"),
	officialAlertsJson: text("official_alerts_json"),
	officialAlertsFetchedAt: text("official_alerts_fetched_at"),
	gaugeRain24hMm: real("gauge_rain_24h_mm"),
	gaugeRainSource: text("gauge_rain_source", { enum: RAIN_GAUGE_SOURCES }),
	gaugeRainStationName: text("gauge_rain_station_name"),
	gaugeRainObservedAt: text("gauge_rain_observed_at"),
	gaugeFetchedAt: text("gauge_fetched_at"),
	syncStatus: text("sync_status", { enum: WEATHER_SYNC_STATUSES })
		.notNull()
		.default("pending"),
	lastError: text("last_error"),
	updatedAt: text("updated_at").notNull(),
});

export type WeatherCityRow = typeof weatherCities.$inferSelect;
export type NewWeatherCityRow = typeof weatherCities.$inferInsert;

export const weatherSourceState = sqliteTable(
	"weather_source_state",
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
	(table) => [
		index("weather_source_state_next_attempt_idx").on(table.nextAttemptAt),
	],
);

export type WeatherSourceStateRow = typeof weatherSourceState.$inferSelect;
export type NewWeatherSourceStateRow = typeof weatherSourceState.$inferInsert;

export const weatherSyncRuns = sqliteTable(
	"weather_sync_runs",
	{
		id: integer("id").primaryKey(),
		trigger: text("trigger", { enum: WEATHER_SYNC_TRIGGERS }).notNull(),
		status: text("status", { enum: WEATHER_SYNC_RUN_STATUSES }).notNull(),
		succeededCount: integer("succeeded_count").notNull(),
		failedCount: integer("failed_count").notNull(),
		startedAt: text("started_at").notNull(),
		completedAt: text("completed_at").notNull(),
		errorSummary: text("error_summary"),
	},
	(table) => [
		index("weather_sync_runs_completed_at_idx").on(table.completedAt),
		index("weather_sync_runs_succeeded_completed_at_idx").on(
			table.succeededCount,
			table.completedAt,
		),
	],
);

export type WeatherSyncRunRow = typeof weatherSyncRuns.$inferSelect;
export type NewWeatherSyncRunRow = typeof weatherSyncRuns.$inferInsert;
