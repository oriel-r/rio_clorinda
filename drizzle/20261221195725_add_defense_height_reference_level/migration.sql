PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_hydrometry_reference_levels` (
	`id` text PRIMARY KEY,
	`station_id` text NOT NULL,
	`label` text NOT NULL,
	`level_meters` real NOT NULL,
	`peak_observed_at` text,
	`source` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_hydrometry_reference_levels`(`id`, `station_id`, `label`, `level_meters`, `peak_observed_at`, `source`, `updated_at`) SELECT `id`, `station_id`, `label`, `level_meters`, `peak_observed_at`, `source`, `updated_at` FROM `hydrometry_reference_levels`;--> statement-breakpoint
DROP TABLE `hydrometry_reference_levels`;--> statement-breakpoint
ALTER TABLE `__new_hydrometry_reference_levels` RENAME TO `hydrometry_reference_levels`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `hydrometry_reference_levels_station_id_idx` ON `hydrometry_reference_levels` (`station_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `hydrometry_reference_levels_station_label_idx` ON `hydrometry_reference_levels` (`station_id`,`label`);
--> statement-breakpoint
INSERT INTO `hydrometry_reference_levels` (`id`, `station_id`, `label`, `level_meters`, `peak_observed_at`, `source`, `updated_at`) VALUES
('puerto-pilcomayo-pna-defensa', 'ina-puerto-pilcomayo-pna', 'Altura de la defensa', 10.4, NULL, 'Defensa costera de Clorinda (escala PNA)', '2026-12-21T17:45:00.000Z');