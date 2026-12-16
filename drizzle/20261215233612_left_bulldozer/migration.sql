CREATE TABLE `pumping_station_status_events` (
	`id` text PRIMARY KEY,
	`station_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `fk_pumping_station_status_events_station_id_pumping_stations_id_fk` FOREIGN KEY (`station_id`) REFERENCES `pumping_stations`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `pumping_station_status_events_station_created_idx` ON `pumping_station_status_events` (`station_id`,`created_at`);