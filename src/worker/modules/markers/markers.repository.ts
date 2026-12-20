import { and, asc, count, eq, inArray, isNull, lt } from "drizzle-orm";
import type {
	CreateMarkerBody,
	MarkerModerationStatus,
	UpdateMarkerBody,
} from "../../../shared/markers";
import type { Database } from "../../platform/cloudflare/db";
import {
	type Marker,
	type MarkerImage,
	type MarkerResolutionReview,
	markerImages,
	markerResolutionReviews,
	markers,
} from "./markers.schema";

export interface MarkersRepositoryOptions {
	db: Database;
	now?: () => Date;
}

export interface PreparedMarkerImage {
	id: string;
	key: string;
	contentType: MarkerImage["contentType"];
	sizeBytes: number;
	sortOrder: number;
}

export interface PreparedResolutionReview {
	id: string;
	imageKey: string;
	contentType: MarkerResolutionReview["contentType"];
	sizeBytes: number;
}

export interface ModerationMarkerRecord {
	marker: Marker;
	images: MarkerImage[];
}

export function createMarkersRepository(options: MarkersRepositoryOptions) {
	const { db } = options;
	const now = options.now ?? (() => new Date());
	const isActive = isNull(markers.deletedAt);
	const isApproved = eq(markers.moderationStatus, "approved");
	const isPending = and(isActive, eq(markers.moderationStatus, "pending"));

	return {
		async listActive(): Promise<Marker[]> {
			return db
				.select()
				.from(markers)
				.where(and(isActive, isApproved))
				.orderBy(asc(markers.createdAt), asc(markers.id));
		},
		async listImagesForMarkers(
			markerIds: string[],
		): Promise<MarkerImage[]> {
			if (markerIds.length === 0) {
				return [];
			}
			return db
				.select()
				.from(markerImages)
				.where(inArray(markerImages.markerId, markerIds))
				.orderBy(
					asc(markerImages.markerId),
					asc(markerImages.sortOrder),
					asc(markerImages.id),
				);
		},
		async findActiveMarkerImage(
			markerId: string,
			imageId: string,
		): Promise<MarkerImage | null> {
			const [row] = await db
				.select({ image: markerImages })
				.from(markerImages)
				.innerJoin(markers, eq(markerImages.markerId, markers.id))
				.where(
					and(
						eq(markerImages.id, imageId),
						eq(markerImages.markerId, markerId),
						isActive,
						isApproved,
					),
				)
				.limit(1);
			return row?.image ?? null;
		},
		async findActiveById(id: string): Promise<Marker | null> {
			const [row] = await db
				.select()
				.from(markers)
				.where(and(eq(markers.id, id), isActive))
				.limit(1);
			return row ?? null;
		},
		async countActive(): Promise<number> {
			const [row] = await db
				.select({ total: count() })
				.from(markers)
				.where(
					and(
						isActive,
						inArray(markers.status, ["active", "pending_review"]),
					),
				);
			return row?.total ?? 0;
		},
		async create(
			input: CreateMarkerBody,
			markerId: string,
			images: PreparedMarkerImage[] = [],
			ownerSessionHash: string | null = null,
			moderationStatus: MarkerModerationStatus = "approved",
		): Promise<{ marker: Marker; images: MarkerImage[] }> {
			const timestamp = now().toISOString();
			const marker: Marker = {
				id: markerId,
				type: input.type,
				status: "active",
				moderationStatus,
				moderatedAt: moderationStatus === "approved" ? timestamp : null,
				description: input.description ?? null,
				contactPhone: input.contactPhone ?? null,
				donationCategories: input.donationCategories ?? null,
				lng: input.lng,
				lat: input.lat,
				createdAt: timestamp,
				updatedAt: timestamp,
				createdBySessionHash: ownerSessionHash,
				deletedAt: null,
			};
			const imageRows: MarkerImage[] = images.map((image) => ({
				...image,
				markerId,
				createdAt: timestamp,
			}));

			const statements = [
				db.insert(markers).values(marker),
				...imageRows.map((image) => db.insert(markerImages).values(image)),
			];
			await db.batch(statements as [(typeof statements)[number], ...(typeof statements)[number][]]);

			return { marker, images: imageRows };
		},
		async updateMarker(
			id: string,
			patch: UpdateMarkerBody,
		): Promise<Marker | null> {
			const [row] = await db
				.update(markers)
				.set({
					lng: patch.lng,
					lat: patch.lat,
					updatedAt: now().toISOString(),
				})
				.where(
					and(eq(markers.id, id), isActive, eq(markers.status, "active")),
				)
				.returning();
			return row ?? null;
		},
		async submitResolutionReview(
			markerId: string,
			review: PreparedResolutionReview,
			submittedBySessionHash: string | null,
		): Promise<Marker | null> {
			const timestamp = now().toISOString();
			const [updated] = await db
				.update(markers)
				.set({ status: "pending_review", updatedAt: timestamp })
				.where(
					and(
						eq(markers.id, markerId),
						isActive,
						isApproved,
						eq(markers.status, "active"),
					),
				)
				.returning();
			if (!updated) {
				return null;
			}
			try {
				await db.insert(markerResolutionReviews).values({
					...review,
					markerId,
					submittedBySessionHash,
					createdAt: timestamp,
				});
			} catch (cause) {
				await db
					.update(markers)
					.set({ status: "active", updatedAt: now().toISOString() })
					.where(
						and(
							eq(markers.id, markerId),
							eq(markers.status, "pending_review"),
						),
					);
				throw cause;
			}
			return updated;
		},
		async softDelete(id: string): Promise<boolean> {
			const timestamp = now().toISOString();
			const rows = await db
				.update(markers)
				.set({ deletedAt: timestamp, updatedAt: timestamp })
				.where(
					and(eq(markers.id, id), isActive, eq(markers.status, "active")),
				)
				.returning({ id: markers.id });
			return rows.length > 0;
		},
		async countPendingForSession(sessionHash: string): Promise<number> {
			const [row] = await db
				.select({ total: count() })
				.from(markers)
				.where(
					and(isPending, eq(markers.createdBySessionHash, sessionHash)),
				);
			return row?.total ?? 0;
		},
		async findForModeration(
			markerId: string,
		): Promise<ModerationMarkerRecord | null> {
			const [marker] = await db
				.select()
				.from(markers)
				.where(and(eq(markers.id, markerId), isPending))
				.limit(1);
			if (!marker) {
				return null;
			}
			const images = await db
				.select()
				.from(markerImages)
				.where(eq(markerImages.markerId, markerId))
				.orderBy(
					asc(markerImages.sortOrder),
					asc(markerImages.id),
				);
			return { marker, images };
		},
		async listPendingModerationBefore(
			createdBefore: string,
			limit: number,
		): Promise<Marker[]> {
			return db
				.select()
				.from(markers)
				.where(and(isPending, lt(markers.createdAt, createdBefore)))
				.orderBy(asc(markers.createdAt), asc(markers.id))
				.limit(limit);
		},
		async approveModeration(
			markerId: string,
			images: Array<{ id: string; key: string }>,
			moderatedAt: string,
		): Promise<void> {
			const statements = [
				...images.map((image) =>
					db
						.update(markerImages)
						.set({ key: image.key })
						.where(eq(markerImages.id, image.id)),
				),
				db
					.update(markers)
					.set({ moderationStatus: "approved", moderatedAt })
					.where(
						and(
							eq(markers.id, markerId),
							isActive,
							eq(markers.moderationStatus, "pending"),
						),
					),
			];
			await db.batch(
				statements as [
					(typeof statements)[number],
					...(typeof statements)[number][],
				],
			);
		},
		async purgePendingMarker(markerId: string): Promise<void> {
			const pendingMarker = db
				.select({ id: markers.id })
				.from(markers)
				.where(
					and(
						eq(markers.id, markerId),
						eq(markers.moderationStatus, "pending"),
					),
				);
			await db.batch([
				db
					.delete(markerImages)
					.where(inArray(markerImages.markerId, pendingMarker)),
				db
					.delete(markers)
					.where(
						and(
							eq(markers.id, markerId),
							eq(markers.moderationStatus, "pending"),
						),
					),
			]);
		},
	};
}

export type MarkersRepository = ReturnType<typeof createMarkersRepository>;
