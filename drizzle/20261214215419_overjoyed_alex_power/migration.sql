CREATE TABLE `markers` (
	`id` text PRIMARY KEY,
	`lng` real NOT NULL,
	`lat` real NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
CREATE INDEX `markers_deleted_at_idx` ON `markers` (`deleted_at`);