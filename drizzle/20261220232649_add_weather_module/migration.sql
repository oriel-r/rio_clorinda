CREATE TABLE `weather_cities` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`country` text NOT NULL,
	`lng` real NOT NULL,
	`lat` real NOT NULL,
	`open_meteo_json` text,
	`open_meteo_fetched_at` text,
	`official_alerts_json` text,
	`official_alerts_fetched_at` text,
	`gauge_rain_24h_mm` real,
	`gauge_rain_source` text,
	`gauge_rain_station_name` text,
	`gauge_rain_observed_at` text,
	`gauge_fetched_at` text,
	`sync_status` text DEFAULT 'pending' NOT NULL,
	`last_error` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `weather_source_state` (
	`source_id` text PRIMARY KEY,
	`last_attempt_at` text,
	`last_success_at` text,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text,
	`lease_owner` text,
	`lease_expires_at` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `weather_sync_runs` (
	`id` integer PRIMARY KEY,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`succeeded_count` integer NOT NULL,
	`failed_count` integer NOT NULL,
	`started_at` text NOT NULL,
	`completed_at` text NOT NULL,
	`error_summary` text
);
--> statement-breakpoint
CREATE INDEX `weather_source_state_next_attempt_idx` ON `weather_source_state` (`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `weather_sync_runs_completed_at_idx` ON `weather_sync_runs` (`completed_at`);--> statement-breakpoint
CREATE INDEX `weather_sync_runs_succeeded_completed_at_idx` ON `weather_sync_runs` (`succeeded_count`,`completed_at`);