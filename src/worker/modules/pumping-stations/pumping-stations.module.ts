import {
	createPumpingStationsRepository,
	type PumpingStationsRepositoryOptions,
} from "./pumping-stations.repository";
import { createPumpingStationsService } from "./pumping-stations.service";

export function createPumpingStationsModule(
	options: PumpingStationsRepositoryOptions,
) {
	const service = createPumpingStationsService(
		createPumpingStationsRepository(options),
	);
	return {
		list: service.list,
		listHistory: service.listHistory,
		updateStatus: service.updateStatus,
	};
}

export type PumpingStationsModule = ReturnType<
	typeof createPumpingStationsModule
>;
