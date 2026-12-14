import {
	createMarkersRepository,
	type MarkersRepositoryOptions,
} from "./markers.repository";
import { createMarkersService } from "./markers.service";

export function createMarkersModule(options: MarkersRepositoryOptions) {
	const service = createMarkersService(createMarkersRepository(options));

	return {
		list: service.list,
		create: service.create,
		move: service.move,
		remove: service.remove,
	};
}

export type MarkersModule = ReturnType<typeof createMarkersModule>;
