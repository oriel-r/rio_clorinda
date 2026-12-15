import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import type {
	CreateMarkerBody,
	MarkerPosition,
} from "../../../shared/markers";
import type { Database } from "../../platform/cloudflare/db";
import {
	type Marker,
	type MarkerImage,
	markerImages,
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

export function createMarkersRepository(options: MarkersRepositoryOptions) {
	const { db } = options;
	const now = options.now ?? (() => new Date());
	const isActive = isNull(markers.deletedAt);

	return {
		async listActive(): Promise<Marker[]> {
			return db
				.select()
				.from(markers)
				.where(isActive)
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
						isNull(markers.deletedAt),
					),
				)
				.limit(1);
			return row?.image ?? null;
		},
		async countActive(): Promise<number> {
			const [row] = await db
				.select({ total: count() })
				.from(markers)
				.where(isActive);
			return row?.total ?? 0;
		},
		async create(
			input: CreateMarkerBody,
			markerId: string,
			images: PreparedMarkerImage[] = [],
		): Promise<{ marker: Marker; images: MarkerImage[] }> {
			const timestamp = now().toISOString();
			const marker: Marker = {
				id: markerId,
				type: input.type,
				description: input.description ?? null,
				lng: input.lng,
				lat: input.lat,
				createdAt: timestamp,
				updatedAt: timestamp,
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
		async updatePosition(
			id: string,
			position: MarkerPosition,
		): Promise<Marker | null> {
			const [row] = await db
				.update(markers)
				.set({
					lng: position.lng,
					lat: position.lat,
					updatedAt: now().toISOString(),
				})
				.where(and(eq(markers.id, id), isActive))
				.returning();
			return row ?? null;
		},
		async softDelete(id: string): Promise<boolean> {
			const timestamp = now().toISOString();
			const rows = await db
				.update(markers)
				.set({ deletedAt: timestamp, updatedAt: timestamp })
				.where(and(eq(markers.id, id), isActive))
				.returning({ id: markers.id });
			return rows.length > 0;
		},
	};
}

export type MarkersRepository = ReturnType<typeof createMarkersRepository>;
