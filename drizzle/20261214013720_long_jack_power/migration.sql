CREATE TABLE `hydrometry_stations` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`river` text NOT NULL,
	`country` text NOT NULL,
	`agency` text NOT NULL,
	`role` text NOT NULL,
	`lng` real NOT NULL,
	`lat` real NOT NULL,
	`scale_system` text NOT NULL,
	`external_ref` text NOT NULL,
	`is_proxied` integer DEFAULT false NOT NULL,
	`proxy_source_station_id` text,
	`proxy_note` text,
	`level_meters` real,
	`raw_value` real,
	`raw_unit` text,
	`daily_delta_meters` real,
	`flood_status` text,
	`alert_margin_meters` real,
	`alert_level_meters` real,
	`evacuation_level_meters` real,
	`low_water_level_meters` real,
	`observed_at` text,
	`fetched_at` text,
	`time_precision` text,
	`sync_status` text DEFAULT 'pending' NOT NULL,
	`last_error` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `hydrometry_sync_runs` (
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
CREATE TABLE `hydrometry_trend_points` (
	`station_id` text NOT NULL,
	`observed_at` text NOT NULL,
	`level_meters` real NOT NULL,
	`time_precision` text DEFAULT 'instant' NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `hydrometry_trend_points_pk` PRIMARY KEY(`station_id`, `observed_at`),
	CONSTRAINT `fk_hydrometry_trend_points_station_id_hydrometry_stations_id_fk` FOREIGN KEY (`station_id`) REFERENCES `hydrometry_stations`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `hydrometry_stations_river_role_idx` ON `hydrometry_stations` (`river`,`role`);--> statement-breakpoint
CREATE INDEX `hydrometry_sync_runs_completed_at_idx` ON `hydrometry_sync_runs` (`completed_at`);--> statement-breakpoint
CREATE INDEX `hydrometry_sync_runs_succeeded_completed_at_idx` ON `hydrometry_sync_runs` (`succeeded_count`,`completed_at`);--> statement-breakpoint
CREATE INDEX `hydrometry_trend_points_observed_at_idx` ON `hydrometry_trend_points` (`observed_at`);