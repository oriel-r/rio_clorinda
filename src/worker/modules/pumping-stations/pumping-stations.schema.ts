import { real, sqliteTable, text } from "drizzle-orm/sqlite-core";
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
