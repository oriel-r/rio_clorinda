import { index, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const roadClosures = sqliteTable(
	"road_closures",
	{
		id: text("id").primaryKey(),
		title: text("title").notNull(),
		description: text("description"),
		lng: real("lng").notNull(),
		lat: real("lat").notNull(),
		startsAt: text("starts_at"),
		endsAt: text("ends_at"),
		createdAt: text("created_at").notNull(),
		updatedAt: text("updated_at").notNull(),
		deletedAt: text("deleted_at"),
	},
	(table) => [
		index("road_closures_deleted_at_ends_at_idx").on(
			table.deletedAt,
			table.endsAt,
		),
	],
);

export type RoadClosure = typeof roadClosures.$inferSelect;
export type NewRoadClosure = typeof roadClosures.$inferInsert;
