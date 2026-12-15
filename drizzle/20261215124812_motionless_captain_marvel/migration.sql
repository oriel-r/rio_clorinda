CREATE TABLE `hydrometry_reference_levels` (
	`id` text PRIMARY KEY,
	`station_id` text NOT NULL,
	`label` text NOT NULL,
	`level_meters` real NOT NULL,
	`peak_observed_at` text NOT NULL,
	`source` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `hydrometry_reference_levels_station_id_idx` ON `hydrometry_reference_levels` (`station_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `hydrometry_reference_levels_station_label_idx` ON `hydrometry_reference_levels` (`station_id`,`label`);--> statement-breakpoint
INSERT INTO `hydrometry_reference_levels` (`id`, `station_id`, `label`, `level_meters`, `peak_observed_at`, `source`, `updated_at`) VALUES
('puerto-pilcomayo-pna-1983', 'ina-puerto-pilcomayo-pna', '1983', 9.22, '1983-05-30T15:00:00.000Z', 'INA Alerta5 serie 55 (PNA)', '2026-12-15T12:48:17.000Z'),
('puerto-pilcomayo-pna-1992', 'ina-puerto-pilcomayo-pna', '1992', 8.8, '1992-06-06T15:00:00.000Z', 'INA Alerta5 serie 55 (PNA)', '2026-12-15T12:48:17.000Z'),
('puerto-pilcomayo-pna-2014', 'ina-puerto-pilcomayo-pna', '2014', 7.85, '2014-07-12T07:00:00.000Z', 'INA Alerta5 serie 55 (PNA)', '2026-12-15T12:48:17.000Z'),
('puerto-pilcomayo-pna-2019', 'ina-puerto-pilcomayo-pna', '2019', 8.03, '2019-05-29T03:00:00.000Z', 'INA Alerta5 serie 55 (PNA)', '2026-12-15T12:48:17.000Z');