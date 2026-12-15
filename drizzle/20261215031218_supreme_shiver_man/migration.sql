CREATE TABLE `marker_images` (
	`id` text PRIMARY KEY,
	`marker_id` text NOT NULL,
	`key` text NOT NULL UNIQUE,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`sort_order` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_marker_images_marker_id_markers_id_fk` FOREIGN KEY (`marker_id`) REFERENCES `markers`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `marker_images_marker_id_idx` ON `marker_images` (`marker_id`);