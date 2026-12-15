import {
	MAX_ACTIVE_MARKERS,
	type MarkerPosition,
	type MarkerResponse,
} from "../../../shared/markers";
import type { MarkersRepository } from "./markers.repository";
import type { Marker } from "./markers.schema";

export class MarkerLimitReachedError extends Error {
	constructor() {
		super(`Marker limit of ${MAX_ACTIVE_MARKERS} reached`);
		this.name = "MarkerLimitReachedError";
	}
}

function toResponse(marker: Marker): MarkerResponse {
	return {
		id: marker.id,
		lng: marker.lng,
		lat: marker.lat,
		createdAt: marker.createdAt,
		updatedAt: marker.updatedAt,
	};
}

export function createMarkersService(repository: MarkersRepository) {
	return {
		async list(): Promise<MarkerResponse[]> {
			return (await repository.listActive()).map(toResponse);
		},
		async create(position: MarkerPosition): Promise<MarkerResponse> {
			if ((await repository.countActive()) >= MAX_ACTIVE_MARKERS) {
				throw new MarkerLimitReachedError();
			}
			return toResponse(await repository.create(position));
		},
		async move(
			id: string,
			position: MarkerPosition,
		): Promise<MarkerResponse | null> {
			const updated = await repository.updatePosition(id, position);
			return updated ? toResponse(updated) : null;
		},
		async remove(id: string): Promise<boolean> {
			return repository.softDelete(id);
		},
	};
}

export type MarkersService = ReturnType<typeof createMarkersService>;
