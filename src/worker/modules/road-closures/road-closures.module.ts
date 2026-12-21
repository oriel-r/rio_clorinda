import {
	createRoadClosuresRepository,
	type RoadClosuresRepositoryOptions,
} from "./road-closures.repository";
import { createRoadClosuresService } from "./road-closures.service";

export function createRoadClosuresModule(
	options: RoadClosuresRepositoryOptions,
) {
	const service = createRoadClosuresService(
		createRoadClosuresRepository(options),
	);
	return {
		list: service.list,
		create: service.create,
		update: service.update,
		remove: service.remove,
	};
}

export type RoadClosuresModule = ReturnType<typeof createRoadClosuresModule>;
