import { desc, eq, sql } from "drizzle-orm";
import {
	MAX_PUMPING_STATION_HISTORY,
	type PumpingStationStatus,
} from "../../../shared/pumping-stations";
import type { Database } from "../../platform/cloudflare/db";
import {
	type PumpingStation,
	type PumpingStationStatusEvent,
	pumpingStations,
	pumpingStationStatusEvents,
} from "./pumping-stations.schema";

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
				.orderBy(pumpingStations.name, pumpingStations.id);
		},
		async findById(id: string): Promise<PumpingStation | null> {
			const [row] = await db
				.select()
				.from(pumpingStations)
				.where(eq(pumpingStations.id, id))
				.limit(1);
			return row ?? null;
		},
		async listHistory(stationId: string): Promise<PumpingStationStatusEvent[]> {
			return db
				.select()
				.from(pumpingStationStatusEvents)
				.where(eq(pumpingStationStatusEvents.stationId, stationId))
				.orderBy(
					desc(pumpingStationStatusEvents.createdAt),
					desc(pumpingStationStatusEvents.id),
				)
				.limit(MAX_PUMPING_STATION_HISTORY);
		},
		async recordStatus(
			id: string,
			status: PumpingStationStatus,
			eventId: string,
		): Promise<PumpingStation | null> {
			const timestamp = now().toISOString();
			const [updated] = await db.batch([
				db
					.update(pumpingStations)
					.set({ status, statusUpdatedAt: timestamp, updatedAt: timestamp })
					.where(eq(pumpingStations.id, id))
					.returning(),
				db
					.insert(pumpingStationStatusEvents)
					.select(
						db
							.select({
								id: sql<string>`${eventId}`.as("id"),
								stationId: pumpingStations.id,
								status: sql<PumpingStationStatus>`${status}`.as("status"),
								createdAt: sql<string>`${timestamp}`.as("created_at"),
							})
							.from(pumpingStations)
							.where(eq(pumpingStations.id, id)),
					),
			]);
			return updated[0] ?? null;
		},
	};
}

export type PumpingStationsRepository = ReturnType<
	typeof createPumpingStationsRepository
>;
