ALTER TABLE `markers` ADD `follow_up_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `markers` ADD `last_follow_up_sent_at` text;--> statement-breakpoint
ALTER TABLE `markers` ADD `next_follow_up_at` text;--> statement-breakpoint
ALTER TABLE `markers` ADD `follow_up_muted_at` text;--> statement-breakpoint
ALTER TABLE `markers` ADD `last_confirmed_active_at` text;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD `marker_follow_ups_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX `markers_follow_up_due_idx` ON `markers` (`status`,`moderation_status`,`next_follow_up_at`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_actor_session_hash_idx` ON `push_subscriptions` (`actor_session_hash`);