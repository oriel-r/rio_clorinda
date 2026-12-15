import { and, asc, count, eq, isNull } from "drizzle-orm";
import type {
	CreateMarkerBody,
	MarkerPosition,
} from "../../../shared/markers";
import type { Database } from "../../platform/cloudflare/db";
import { type Marker, markers } from "./markers.schema";

export interface MarkersRepositoryOptions {
	db: Database;
	now?: () => Date;
	generateId?: () => string;
}

export function createMarkersRepository(options: MarkersRepositoryOptions) {
	const { db } = options;
	const now = options.now ?? (() => new Date());
	const generateId = options.generateId ?? (() => crypto.randomUUID());
	const isActive = isNull(markers.deletedAt);

	return {
		async listActive(): Promise<Marker[]> {
			return db
				.select()
				.from(markers)
				.where(isActive)
				.orderBy(asc(markers.createdAt), asc(markers.id));
		},
		async countActive(): Promise<number> {
			const [row] = await db
				.select({ total: count() })
				.from(markers)
				.where(isActive);
			return row?.total ?? 0;
		},
		async create(input: CreateMarkerBody): Promise<Marker> {
			const timestamp = now().toISOString();
			const [row] = await db
				.insert(markers)
				.values({
					id: generateId(),
					type: input.type,
					description: input.description ?? null,
					lng: input.lng,
					lat: input.lat,
					createdAt: timestamp,
					updatedAt: timestamp,
				})
				.returning();
			return row;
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
