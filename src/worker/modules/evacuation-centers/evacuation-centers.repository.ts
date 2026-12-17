import { asc } from "drizzle-orm";
import type { Database } from "../../platform/cloudflare/db";
import {
	type EvacuationCenter,
	evacuationCenters,
} from "./evacuation-centers.schema";

export interface EvacuationCentersRepositoryOptions {
	db: Database;
}

export function createEvacuationCentersRepository(
	options: EvacuationCentersRepositoryOptions,
) {
	const { db } = options;

	return {
		async list(): Promise<EvacuationCenter[]> {
			return db
				.select()
				.from(evacuationCenters)
				.orderBy(asc(evacuationCenters.name), asc(evacuationCenters.id));
		},
	};
}

export type EvacuationCentersRepository = ReturnType<
	typeof createEvacuationCentersRepository
>;
