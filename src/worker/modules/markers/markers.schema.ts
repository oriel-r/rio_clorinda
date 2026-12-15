import { index, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { MarkerType } from "../../../shared/markers";

export const markers = sqliteTable(
	"markers",
	{
		id: text("id").primaryKey(),
		type: text("type").$type<MarkerType>().notNull().default("sin-clasificar"),
		description: text("description"),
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
