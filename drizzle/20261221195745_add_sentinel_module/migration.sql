CREATE TABLE `sentinel_scans` (
	`id` text PRIMARY KEY,
	`sensor` text NOT NULL,
	`scene_id` text NOT NULL UNIQUE,
	`captured_at` text NOT NULL,
	`cloud_cover_pct` real,
	`r2_key` text NOT NULL,
	`content_type` text DEFAULT 'image/png' NOT NULL,
	`size_bytes` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`bbox_west` real NOT NULL,
	`bbox_south` real NOT NULL,
	`bbox_east` real NOT NULL,
	`bbox_north` real NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sentinel_source_state` (
	`source_id` text PRIMARY KEY,
	`last_attempt_at` text,
	`last_success_at` text,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text,
	`lease_owner` text,
	`lease_expires_at` text,
	`last_error` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sentinel_scans_sensor_captured_at_idx` ON `sentinel_scans` (`sensor`,`captured_at`);--> statement-breakpoint
CREATE INDEX `sentinel_scans_captured_at_idx` ON `sentinel_scans` (`captured_at`);--> statement-breakpoint
CREATE INDEX `sentinel_source_state_next_attempt_idx` ON `sentinel_source_state` (`next_attempt_at`);