ALTER TABLE `markers` ADD `moderation_status` text DEFAULT 'approved' NOT NULL;--> statement-breakpoint
ALTER TABLE `markers` ADD `moderated_at` text;--> statement-breakpoint
CREATE INDEX `markers_moderation_status_created_idx` ON `markers` (`moderation_status`,`created_at`);