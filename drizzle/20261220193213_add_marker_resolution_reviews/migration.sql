CREATE TABLE `marker_resolution_reviews` (
	`id` text PRIMARY KEY,
	`marker_id` text NOT NULL,
	`image_key` text NOT NULL UNIQUE,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`submitted_by_session_hash` text,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_marker_resolution_reviews_marker_id_markers_id_fk` FOREIGN KEY (`marker_id`) REFERENCES `markers`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `marker_resolution_reviews_marker_id_idx` ON `marker_resolution_reviews` (`marker_id`);