import { index, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const markers = sqliteTable(
	"markers",
	{
		id: text("id").primaryKey(),
		lng: real("lng").notNull(),
		lat: real("lat").notNull(),
		createdAt: text("created_at").notNull(),
		updatedAt: text("updated_at").notNull(),
		deletedAt: text("deleted_at"),
	},
	(table) => [index("markers_deleted_at_idx").on(table.deletedAt)],
);

export type Marker = typeof markers.$inferSelect;
export type NewMarker = typeof markers.$inferInsert;
