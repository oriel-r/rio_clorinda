CREATE TABLE `road_closures` (
	`id` text PRIMARY KEY,
	`title` text NOT NULL,
	`description` text,
	`lng` real NOT NULL,
	`lat` real NOT NULL,
	`starts_at` text,
	`ends_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
CREATE INDEX `road_closures_deleted_at_ends_at_idx` ON `road_closures` (`deleted_at`,`ends_at`);
--> statement-breakpoint
INSERT INTO `road_closures` (`id`, `title`, `description`, `lng`, `lat`, `starts_at`, `ends_at`, `created_at`, `updated_at`, `deleted_at`) VALUES
('san-ignacio-de-loyola', 'Paso Internacional San Ignacio de Loyola', 'Circulación cortada en el paso internacional.', -57.727228, -25.265117, '2026-12-21T03:00:00.000Z', NULL, '2026-12-20T21:35:00.000Z', '2026-12-20T21:35:00.000Z', NULL),
('balsa-puerto-pilcomayo', 'Balsa Puerto Pilcomayo – Itá Enramada', 'Servicio de balsa sin brindar servicio.', -57.65198, -25.37258, '2026-12-11T03:00:00.000Z', NULL, '2026-12-20T22:08:00.000Z', '2026-12-20T22:08:00.000Z', NULL);