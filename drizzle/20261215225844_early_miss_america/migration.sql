CREATE TABLE `pumping_stations` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`lng` real NOT NULL,
	`lat` real NOT NULL,
	`status` text DEFAULT 'unknown' NOT NULL,
	`status_updated_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `pumping_stations` (`id`, `name`, `lng`, `lat`, `status`, `status_updated_at`, `created_at`, `updated_at`) VALUES
('zanjon-centrico', 'Estación de Bombeo - Zanjón Céntrico', -57.713882, -25.285045, 'unknown', NULL, '2026-12-15T22:58:44.000Z', '2026-12-15T22:58:44.000Z'),
('los-andes-y-barrera', 'Estación de Bombeo Los Andes y Barrera', -57.719688, -25.277974, 'unknown', NULL, '2026-12-15T22:58:44.000Z', '2026-12-15T22:58:44.000Z'),
('espana-y-barrera', 'Estación de Bombeo España y Barrera', -57.70625, -25.295728, 'unknown', NULL, '2026-12-15T22:58:44.000Z', '2026-12-15T22:58:44.000Z');
