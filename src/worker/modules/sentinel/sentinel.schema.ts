import {
	index,
	integer,
	real,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";
import { SENTINEL_SENSORS } from "../../../shared/sentinel";

export const sentinelScans = sqliteTable(
	"sentinel_scans",
	{
		id: text("id").primaryKey(),
		sensor: text("sensor", { enum: SENTINEL_SENSORS }).notNull(),
		sceneId: text("scene_id").notNull().unique(),
		capturedAt: text("captured_at").notNull(),
		cloudCoverPct: real("cloud_cover_pct"),
		r2Key: text("r2_key").notNull(),
		contentType: text("content_type").notNull().default("image/png"),
		sizeBytes: integer("size_bytes").notNull(),
		width: integer("width").notNull(),
		height: integer("height").notNull(),
		bboxWest: real("bbox_west").notNull(),
		bboxSouth: real("bbox_south").notNull(),
		bboxEast: real("bbox_east").notNull(),
		bboxNorth: real("bbox_north").notNull(),
		createdAt: text("created_at").notNull(),
	},
	(table) => [
		index("sentinel_scans_sensor_captured_at_idx").on(
			table.sensor,
			table.capturedAt,
		),
		index("sentinel_scans_captured_at_idx").on(table.capturedAt),
	],
);

export type SentinelScanRow = typeof sentinelScans.$inferSelect;
export type NewSentinelScanRow = typeof sentinelScans.$inferInsert;

export const sentinelSourceState = sqliteTable(
	"sentinel_source_state",
	{
		sourceId: text("source_id", { enum: SENTINEL_SENSORS }).primaryKey(),
		lastAttemptAt: text("last_attempt_at"),
		lastSuccessAt: text("last_success_at"),
		consecutiveFailures: integer("consecutive_failures").notNull().default(0),
		nextAttemptAt: text("next_attempt_at"),
		leaseOwner: text("lease_owner"),
		leaseExpiresAt: text("lease_expires_at"),
		lastError: text("last_error"),
		updatedAt: text("updated_at").notNull(),
	},
	(table) => [
		index("sentinel_source_state_next_attempt_idx").on(table.nextAttemptAt),
	],
);

export type SentinelSourceStateRow = typeof sentinelSourceState.$inferSelect;
export type NewSentinelSourceStateRow = typeof sentinelSourceState.$inferInsert;
