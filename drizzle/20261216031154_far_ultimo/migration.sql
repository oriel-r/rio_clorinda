CREATE TABLE `actor_activity` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`session_hash` text NOT NULL,
	`ip_hash` text,
	`kind` text NOT NULL,
	`amount` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `actor_sessions` (
	`session_hash` text PRIMARY KEY,
	`first_seen_at` integer NOT NULL,
	`captcha_until` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `markers` ADD `created_by_session_hash` text;--> statement-breakpoint
CREATE INDEX `actor_activity_session_kind_created_idx` ON `actor_activity` (`session_hash`,`kind`,`created_at`);--> statement-breakpoint
CREATE INDEX `actor_activity_ip_kind_created_idx` ON `actor_activity` (`ip_hash`,`kind`,`created_at`);--> statement-breakpoint
CREATE INDEX `actor_activity_created_idx` ON `actor_activity` (`created_at`);