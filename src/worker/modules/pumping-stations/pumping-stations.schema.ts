import { index, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { PumpingStationStatus } from "../../../shared/pumping-stations";

export const pumpingStations = sqliteTable("pumping_stations", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	lng: real("lng").notNull(),
	lat: real("lat").notNull(),
	status: text("status").$type<PumpingStationStatus>().notNull().default("unknown"),
	statusUpdatedAt: text("status_updated_at"),
	createdAt: text("created_at").notNull(),
	updatedAt: text("updated_at").notNull(),
});

export type PumpingStation = typeof pumpingStations.$inferSelect;

export const pumpingStationStatusEvents = sqliteTable(
	"pumping_station_status_events",
	{
		id: text("id").primaryKey(),
		stationId: text("station_id")
			.notNull()
			.references(() => pumpingStations.id, { onDelete: "cascade" }),
		status: text("status").$type<PumpingStationStatus>().notNull(),
		createdAt: text("created_at").notNull(),
	},
	(table) => [
		index("pumping_station_status_events_station_created_idx").on(
			table.stationId,
			table.createdAt,
		),
	],
);

export type PumpingStationStatusEvent =
	typeof pumpingStationStatusEvents.$inferSelect;
