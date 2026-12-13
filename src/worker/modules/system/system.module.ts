import {
	createSystemRepository,
	type SystemRepositoryOptions,
} from "./system.repository";
import { createSystemService } from "./system.service";

export function createSystemModule(options: SystemRepositoryOptions) {
	const repository = createSystemRepository(options);
	const service = createSystemService(repository);

	return {
		service,
		getHealth: service.getHealth,
		getHello: service.getHello,
		getSetting: service.getSetting,
		upsertSetting: service.upsertSetting,
	};
}

export type SystemModule = ReturnType<typeof createSystemModule>;
