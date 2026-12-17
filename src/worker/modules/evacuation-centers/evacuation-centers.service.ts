import type { EvacuationCenterResponse } from "../../../shared/evacuation-centers";
import type { EvacuationCentersRepository } from "./evacuation-centers.repository";
import type { EvacuationCenter } from "./evacuation-centers.schema";

function toResponse(row: EvacuationCenter): EvacuationCenterResponse {
	return {
		id: row.id,
		name: row.name,
		lng: row.lng,
		lat: row.lat,
	};
}

export function createEvacuationCentersService(
	repository: EvacuationCentersRepository,
) {
	return {
		async list(): Promise<EvacuationCenterResponse[]> {
			return (await repository.list()).map(toResponse);
		},
	};
}
