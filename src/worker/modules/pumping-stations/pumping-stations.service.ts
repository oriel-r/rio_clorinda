import type {
	PumpingStationResponse,
	PumpingStationStatus,
	PumpingStationStatusEventResponse,
} from "../../../shared/pumping-stations";
import type { PumpingStationsRepository } from "./pumping-stations.repository";
import type {
	PumpingStation,
	PumpingStationStatusEvent,
} from "./pumping-stations.schema";

function toResponse(row: PumpingStation): PumpingStationResponse {
	return {
		id: row.id,
		name: row.name,
		lng: row.lng,
		lat: row.lat,
		status: row.status,
		statusUpdatedAt: row.statusUpdatedAt,
	};
}

function toEventResponse(
	row: PumpingStationStatusEvent,
): PumpingStationStatusEventResponse {
	return { id: row.id, status: row.status, createdAt: row.createdAt };
}

export function createPumpingStationsService(
	repository: PumpingStationsRepository,
	generateId: () => string = () => crypto.randomUUID(),
) {
	return {
		async list(): Promise<PumpingStationResponse[]> {
			return (await repository.list()).map(toResponse);
		},
		async listHistory(
			id: string,
		): Promise<PumpingStationStatusEventResponse[] | null> {
			if (!(await repository.findById(id))) {
				return null;
			}
			return (await repository.listHistory(id)).map(toEventResponse);
		},
		async updateStatus(
			id: string,
			status: PumpingStationStatus,
		): Promise<PumpingStationResponse | null> {
			const row = await repository.recordStatus(id, status, generateId());
			return row ? toResponse(row) : null;
		},
	};
}
