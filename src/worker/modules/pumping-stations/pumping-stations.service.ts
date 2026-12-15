import type {
	PumpingStationResponse,
	PumpingStationStatus,
} from "../../../shared/pumping-stations";
import type { PumpingStationsRepository } from "./pumping-stations.repository";
import type { PumpingStation } from "./pumping-stations.schema";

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

export function createPumpingStationsService(
	repository: PumpingStationsRepository,
) {
	return {
		async list(): Promise<PumpingStationResponse[]> {
			return (await repository.list()).map(toResponse);
		},
		async updateStatus(
			id: string,
			status: PumpingStationStatus,
		): Promise<PumpingStationResponse | null> {
			const row = await repository.updateStatus(id, status);
			return row ? toResponse(row) : null;
		},
	};
}
