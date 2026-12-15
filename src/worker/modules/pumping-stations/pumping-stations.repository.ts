import { asc, eq } from "drizzle-orm";
import type { PumpingStationStatus } from "../../../shared/pumping-stations";
import type { Database } from "../../platform/cloudflare/db";
import { type PumpingStation, pumpingStations } from "./pumping-stations.schema";

export interface PumpingStationsRepositoryOptions {
	db: Database;
	now?: () => Date;
}

export function createPumpingStationsRepository(
	options: PumpingStationsRepositoryOptions,
) {
	const { db } = options;
	const now = options.now ?? (() => new Date());

	return {
		async list(): Promise<PumpingStation[]> {
			return db
				.select()
				.from(pumpingStations)
				.orderBy(asc(pumpingStations.name), asc(pumpingStations.id));
		},
		async updateStatus(
			id: string,
			status: PumpingStationStatus,
		): Promise<PumpingStation | null> {
			const timestamp = now().toISOString();
			const [row] = await db
				.update(pumpingStations)
				.set({ status, statusUpdatedAt: timestamp, updatedAt: timestamp })
				.where(eq(pumpingStations.id, id))
				.returning();
			return row ?? null;
		},
	};
}

export type PumpingStationsRepository = ReturnType<
	typeof createPumpingStationsRepository
>;
