import type { MediaStorage } from "../../platform/cloudflare/r2-storage";
import {
	createMarkersRepository,
	type MarkersRepositoryOptions,
} from "./markers.repository";
import { createMarkersService } from "./markers.service";

export interface MarkersModuleOptions extends MarkersRepositoryOptions {
	storage: MediaStorage;
	publicMediaBaseUrl?: string;
	generateId?: () => string;
}

export function createMarkersModule(options: MarkersModuleOptions) {
	const { db, now, storage, publicMediaBaseUrl, generateId } = options;
	const service = createMarkersService(
		createMarkersRepository({ db, now }),
		{ storage, publicMediaBaseUrl, generateId },
	);

	return {
		list: service.list,
		create: service.create,
		update: service.update,
		remove: service.remove,
		getImageContent: service.getImageContent,
	};
}

export type MarkersModule = ReturnType<typeof createMarkersModule>;
