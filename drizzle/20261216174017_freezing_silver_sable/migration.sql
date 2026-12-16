CREATE TABLE `hydrometry_source_state` (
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
CREATE INDEX `hydrometry_source_state_next_attempt_idx` ON `hydrometry_source_state` (`next_attempt_at`);