CREATE TABLE `push_dispatch_state` (
	`key` text PRIMARY KEY,
	`station_id` text NOT NULL,
	`observed_at` text NOT NULL,
	`flood_status` text NOT NULL,
	`dispatched_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`expiration_time` text,
	`actor_session_hash` text,
	`user_agent` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`last_notified_at` text,
	`consecutive_failures` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_uidx` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_created_at_idx` ON `push_subscriptions` (`created_at`);