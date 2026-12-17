import {
	createEvacuationCentersRepository,
	type EvacuationCentersRepositoryOptions,
} from "./evacuation-centers.repository";
import { createEvacuationCentersService } from "./evacuation-centers.service";

export function createEvacuationCentersModule(
	options: EvacuationCentersRepositoryOptions,
) {
	const service = createEvacuationCentersService(
		createEvacuationCentersRepository(options),
	);
	return {
		list: service.list,
	};
}

export type EvacuationCentersModule = ReturnType<
	typeof createEvacuationCentersModule
>;
