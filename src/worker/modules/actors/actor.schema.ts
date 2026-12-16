import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { ActorActivityKind } from "../../core/report-risk";

export const actorSessions = sqliteTable("actor_sessions", {
	sessionHash: text("session_hash").primaryKey(),
	firstSeenAt: integer("first_seen_at").notNull(),
	captchaUntil: integer("captcha_until"),
	updatedAt: integer("updated_at").notNull(),
});

export const actorActivity = sqliteTable(
	"actor_activity",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		sessionHash: text("session_hash").notNull(),
		ipHash: text("ip_hash"),
		kind: text("kind").$type<ActorActivityKind>().notNull(),
		amount: integer("amount").notNull().default(1),
		createdAt: integer("created_at").notNull(),
	},
	(table) => [
		index("actor_activity_session_kind_created_idx").on(
			table.sessionHash,
			table.kind,
			table.createdAt,
		),
		index("actor_activity_ip_kind_created_idx").on(
			table.ipHash,
			table.kind,
			table.createdAt,
		),
		index("actor_activity_created_idx").on(table.createdAt),
	],
);

export type ActorSession = typeof actorSessions.$inferSelect;
export type ActorActivity = typeof actorActivity.$inferSelect;
