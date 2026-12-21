import {
	index,
	integer,
	real,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";
import { ALLOWED_IMAGE_CONTENT_TYPES } from "../../../shared/media";
import type {
	DonationCategory,
	MarkerModerationStatus,
	MarkerStatus,
	MarkerType,
} from "../../../shared/markers";

export const markers = sqliteTable(
	"markers",
	{
		id: text("id").primaryKey(),
		type: text("type").$type<MarkerType>().notNull().default("sin-clasificar"),
		status: text("status").$type<MarkerStatus>().notNull().default("active"),
		moderationStatus: text("moderation_status")
			.$type<MarkerModerationStatus>()
			.notNull()
			.default("approved"),
		moderatedAt: text("moderated_at"),
		description: text("description"),
		contactPhone: text("contact_phone"),
		donationCategories: text("donation_categories", { mode: "json" }).$type<
			DonationCategory[] | null
		>(),
		lng: real("lng").notNull(),
		lat: real("lat").notNull(),
		createdAt: text("created_at").notNull(),
		updatedAt: text("updated_at").notNull(),
		createdBySessionHash: text("created_by_session_hash"),
		followUpCount: integer("follow_up_count").notNull().default(0),
		lastFollowUpSentAt: text("last_follow_up_sent_at"),
		nextFollowUpAt: text("next_follow_up_at"),
		followUpMutedAt: text("follow_up_muted_at"),
		lastConfirmedActiveAt: text("last_confirmed_active_at"),
		deletedAt: text("deleted_at"),
	},
	(table) => [
		index("markers_deleted_at_idx").on(table.deletedAt),
		index("markers_moderation_status_created_idx").on(
			table.moderationStatus,
			table.createdAt,
		),
		index("markers_follow_up_due_idx").on(
			table.status,
			table.moderationStatus,
			table.nextFollowUpAt,
		),
	],
);

export type Marker = typeof markers.$inferSelect;
export type NewMarker = typeof markers.$inferInsert;

export const markerImages = sqliteTable(
	"marker_images",
	{
		id: text("id").primaryKey(),
		markerId: text("marker_id")
			.notNull()
			.references(() => markers.id, { onDelete: "cascade" }),
		key: text("key").notNull().unique(),
		contentType: text("content_type", {
			enum: ALLOWED_IMAGE_CONTENT_TYPES,
		}).notNull(),
		sizeBytes: integer("size_bytes").notNull(),
		sortOrder: integer("sort_order").notNull(),
		createdAt: text("created_at").notNull(),
	},
	(table) => [index("marker_images_marker_id_idx").on(table.markerId)],
);

export type MarkerImage = typeof markerImages.$inferSelect;
export type NewMarkerImage = typeof markerImages.$inferInsert;

export const markerResolutionReviews = sqliteTable(
	"marker_resolution_reviews",
	{
		id: text("id").primaryKey(),
		markerId: text("marker_id")
			.notNull()
			.references(() => markers.id, { onDelete: "cascade" }),
		imageKey: text("image_key").notNull().unique(),
		contentType: text("content_type", {
			enum: ALLOWED_IMAGE_CONTENT_TYPES,
		}).notNull(),
		sizeBytes: integer("size_bytes").notNull(),
		submittedBySessionHash: text("submitted_by_session_hash"),
		createdAt: text("created_at").notNull(),
	},
	(table) => [
		index("marker_resolution_reviews_marker_id_idx").on(table.markerId),
	],
);

export type MarkerResolutionReview =
	typeof markerResolutionReviews.$inferSelect;
export type NewMarkerResolutionReview =
	typeof markerResolutionReviews.$inferInsert;
