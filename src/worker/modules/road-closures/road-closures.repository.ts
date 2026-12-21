import { and, asc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Database } from "../../platform/cloudflare/db";
import {
	type NewRoadClosure,
	type RoadClosure,
	roadClosures,
} from "./road-closures.schema";

export interface RoadClosuresRepositoryOptions {
	db: Database;
}

function visibleWhere(nowIso: string) {
	return and(
		isNull(roadClosures.deletedAt),
		or(isNull(roadClosures.endsAt), gt(roadClosures.endsAt, nowIso)),
	);
}

export function createRoadClosuresRepository(
	options: RoadClosuresRepositoryOptions,
) {
	const { db } = options;

	return {
		async listVisible(nowIso: string): Promise<RoadClosure[]> {
			return db
				.select()
				.from(roadClosures)
				.where(visibleWhere(nowIso))
				.orderBy(
					asc(roadClosures.startsAt),
					asc(roadClosures.title),
					asc(roadClosures.id),
				);
		},
		async countVisible(nowIso: string): Promise<number> {
			const [row] = await db
				.select({ count: sql<number>`count(*)` })
				.from(roadClosures)
				.where(visibleWhere(nowIso));
			return Number(row?.count ?? 0);
		},
		async findActiveById(id: string): Promise<RoadClosure | null> {
			const [row] = await db
				.select()
				.from(roadClosures)
				.where(and(eq(roadClosures.id, id), isNull(roadClosures.deletedAt)))
				.limit(1);
			return row ?? null;
		},
		async create(row: NewRoadClosure): Promise<RoadClosure> {
			const [inserted] = await db.insert(roadClosures).values(row).returning();
			return inserted;
		},
		async update(
			id: string,
			patch: Partial<NewRoadClosure>,
		): Promise<RoadClosure | null> {
			const [updated] = await db
				.update(roadClosures)
				.set(patch)
				.where(and(eq(roadClosures.id, id), isNull(roadClosures.deletedAt)))
				.returning();
			return updated ?? null;
		},
		async softDelete(id: string, deletedAt: string): Promise<boolean> {
			const deleted = await db
				.update(roadClosures)
				.set({ deletedAt, updatedAt: deletedAt })
				.where(and(eq(roadClosures.id, id), isNull(roadClosures.deletedAt)))
				.returning({ id: roadClosures.id });
			return deleted.length > 0;
		},
	};
}

export type RoadClosuresRepository = ReturnType<
	typeof createRoadClosuresRepository
>;
