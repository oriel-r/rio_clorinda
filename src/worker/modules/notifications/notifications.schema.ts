import {
	index,
	integer,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { FLOOD_STATUSES } from "../../../shared/hydrometry";

export const pushSubscriptions = sqliteTable(
	"push_subscriptions",
	{
		id: text("id").primaryKey(),
		endpoint: text("endpoint").notNull(),
		p256dh: text("p256dh").notNull(),
		auth: text("auth").notNull(),
		expirationTime: text("expiration_time"),
		actorSessionHash: text("actor_session_hash"),
		userAgent: text("user_agent"),
		markerFollowUpsEnabled: integer("marker_follow_ups_enabled", {
			mode: "boolean",
		})
			.notNull()
			.default(true),
		createdAt: text("created_at").notNull(),
		updatedAt: text("updated_at").notNull(),
		lastNotifiedAt: text("last_notified_at"),
		consecutiveFailures: integer("consecutive_failures").notNull().default(0),
	},
	(table) => [
		uniqueIndex("push_subscriptions_endpoint_uidx").on(table.endpoint),
		index("push_subscriptions_created_at_idx").on(table.createdAt),
		index("push_subscriptions_actor_session_hash_idx").on(
			table.actorSessionHash,
		),
	],
);

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type NewPushSubscriptionRow = typeof pushSubscriptions.$inferInsert;

export const pushDispatchState = sqliteTable("push_dispatch_state", {
	key: text("key").primaryKey(),
	stationId: text("station_id").notNull(),
	observedAt: text("observed_at").notNull(),
	floodStatus: text("flood_status", { enum: FLOOD_STATUSES }).notNull(),
	dispatchedAt: text("dispatched_at").notNull(),
	updatedAt: text("updated_at").notNull(),
});

export type PushDispatchStateRow = typeof pushDispatchState.$inferSelect;
export type NewPushDispatchStateRow = typeof pushDispatchState.$inferInsert;
