import {
	and,
	asc,
	count,
	eq,
	gte,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
} from "drizzle-orm";
import {
	CREATABLE_MARKER_TYPES,
	type CreatableMarkerType,
	type CreateMarkerBody,
	LEGACY_MARKER_TYPE,
	type MarkerFollowUpAction,
	type MarkerModerationStatus,
	type UpdateMarkerBody,
} from "../../../shared/markers";
import {
	computeNextFollowUpAt,
	MAX_MARKER_FOLLOW_UPS,
} from "../../../shared/notifications";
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

export interface DueMarkerFollowUpCandidate {
	id: string;
	type: CreatableMarkerType;
	description: string | null;
	createdBySessionHash: string;
	followUpCount: number;
	nextFollowUpAt: string;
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
			const createdDate = now();
			const timestamp = createdDate.toISOString();
			const nextFollowUpAt =
				(input.type as string) === LEGACY_MARKER_TYPE
					? null
					: computeNextFollowUpAt(createdDate.getTime(), 0);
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
				followUpCount: 0,
				lastFollowUpSentAt: null,
				nextFollowUpAt,
				followUpMutedAt: null,
				lastConfirmedActiveAt: null,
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
				.set({
					status: "pending_review",
					nextFollowUpAt: null,
					updatedAt: timestamp,
				})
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
				.set({
					deletedAt: timestamp,
					nextFollowUpAt: null,
					updatedAt: timestamp,
				})
				.where(
					and(eq(markers.id, id), isActive, eq(markers.status, "active")),
				)
				.returning({ id: markers.id });
			return rows.length > 0;
		},
		async listDueFollowUpCandidates(
			nowIso: string,
			cooldownSinceIso: string,
		): Promise<DueMarkerFollowUpCandidate[]> {
			const [dueRows, cooldownRows] = await Promise.all([
				db
					.select({
						id: markers.id,
						type: markers.type,
						description: markers.description,
						createdBySessionHash: markers.createdBySessionHash,
						followUpCount: markers.followUpCount,
						nextFollowUpAt: markers.nextFollowUpAt,
					})
					.from(markers)
					.where(
						and(
							isActive,
							eq(markers.status, "active"),
							isApproved,
							isNull(markers.followUpMutedAt),
							isNotNull(markers.createdBySessionHash),
							isNotNull(markers.nextFollowUpAt),
							lte(markers.nextFollowUpAt, nowIso),
							lt(markers.followUpCount, MAX_MARKER_FOLLOW_UPS),
							inArray(markers.type, [...CREATABLE_MARKER_TYPES]),
						),
					)
					.orderBy(asc(markers.nextFollowUpAt), asc(markers.createdAt)),
				db
					.selectDistinct({
						createdBySessionHash: markers.createdBySessionHash,
					})
					.from(markers)
					.where(
						and(
							isActive,
							isNotNull(markers.createdBySessionHash),
							isNotNull(markers.lastFollowUpSentAt),
							gte(markers.lastFollowUpSentAt, cooldownSinceIso),
						),
					),
			]);

			const cooledDownActors = new Set<string>();
			for (const row of cooldownRows) {
				if (row.createdBySessionHash) {
					cooledDownActors.add(row.createdBySessionHash);
				}
			}

			const selectedByActor = new Set<string>();
			const candidates: DueMarkerFollowUpCandidate[] = [];
			for (const row of dueRows) {
				const sessionHash = row.createdBySessionHash;
				const nextFollowUpAt = row.nextFollowUpAt;
				if (
					!sessionHash ||
					!nextFollowUpAt ||
					row.type === LEGACY_MARKER_TYPE ||
					cooledDownActors.has(sessionHash) ||
					selectedByActor.has(sessionHash)
				) {
					continue;
				}
				selectedByActor.add(sessionHash);
				candidates.push({
					id: row.id,
					type: row.type,
					description: row.description,
					createdBySessionHash: sessionHash,
					followUpCount: row.followUpCount,
					nextFollowUpAt,
				});
			}
			return candidates;
		},
		async claimFollowUpDispatch(
			markerId: string,
			expectedFollowUpCount: number,
			nowIso: string,
		): Promise<boolean> {
			const nextCount = expectedFollowUpCount + 1;
			const nextFollowUpAt = computeNextFollowUpAt(
				Date.parse(nowIso),
				nextCount,
			);
			const rows = await db
				.update(markers)
				.set({
					followUpCount: nextCount,
					lastFollowUpSentAt: nowIso,
					nextFollowUpAt,
					updatedAt: nowIso,
				})
				.where(
					and(
						eq(markers.id, markerId),
						isActive,
						eq(markers.status, "active"),
						isApproved,
						isNull(markers.followUpMutedAt),
						eq(markers.followUpCount, expectedFollowUpCount),
						isNotNull(markers.nextFollowUpAt),
						lte(markers.nextFollowUpAt, nowIso),
					),
				)
				.returning({ id: markers.id });
			return rows.length > 0;
		},
		async recordFollowUpResponse(
			markerId: string,
			action: MarkerFollowUpAction,
			nowIso: string,
		): Promise<Marker | null> {
			const existing = await db
				.select()
				.from(markers)
				.where(
					and(
						eq(markers.id, markerId),
						isActive,
						eq(markers.status, "active"),
						isApproved,
					),
				)
				.limit(1)
				.then((rows) => rows[0] ?? null);
			if (!existing) {
				return null;
			}

			if (action === "mute") {
				const [updated] = await db
					.update(markers)
					.set({
						followUpMutedAt: nowIso,
						nextFollowUpAt: null,
						updatedAt: nowIso,
					})
					.where(
						and(
							eq(markers.id, markerId),
							isActive,
							eq(markers.status, "active"),
							isApproved,
						),
					)
					.returning();
				return updated ?? null;
			}

			const nowMs = Date.parse(nowIso);
			const isDue =
				existing.nextFollowUpAt !== null && existing.nextFollowUpAt <= nowIso;
			let nextCount = existing.followUpCount;
			let nextFollowUpSentAt = existing.lastFollowUpSentAt;
			let nextFollowUpAt: string | null = null;

			if (isDue) {
				nextCount = Math.min(MAX_MARKER_FOLLOW_UPS, existing.followUpCount + 1);
				nextFollowUpSentAt = nowIso;
				nextFollowUpAt = existing.followUpMutedAt
					? null
					: computeNextFollowUpAt(nowMs, nextCount);
			} else if (!existing.followUpMutedAt) {
				const computed = computeNextFollowUpAt(nowMs, existing.followUpCount);
				if (computed === null) {
					nextFollowUpAt = null;
				} else if (
					existing.nextFollowUpAt === null ||
					computed > existing.nextFollowUpAt
				) {
					nextFollowUpAt = computed;
				} else {
					nextFollowUpAt = existing.nextFollowUpAt;
				}
			}

			const [updated] = await db
				.update(markers)
				.set({
					followUpCount: nextCount,
					lastFollowUpSentAt: nextFollowUpSentAt,
					lastConfirmedActiveAt: nowIso,
					nextFollowUpAt,
					updatedAt: nowIso,
				})
				.where(
					and(
						eq(markers.id, markerId),
						isActive,
						eq(markers.status, "active"),
						isApproved,
					),
				)
				.returning();
			return updated ?? null;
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
