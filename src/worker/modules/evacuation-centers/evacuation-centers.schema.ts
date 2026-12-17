import { real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const evacuationCenters = sqliteTable("evacuation_centers", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	lng: real("lng").notNull(),
	lat: real("lat").notNull(),
	createdAt: text("created_at").notNull(),
	updatedAt: text("updated_at").notNull(),
});

export type EvacuationCenter = typeof evacuationCenters.$inferSelect;
