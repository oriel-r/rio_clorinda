import type { UploadPresigner } from "../../platform/cloudflare/r2-presigner";
import {
	createMediaService,
	type MediaServiceOptions,
} from "./media.service";

export interface MediaModuleOptions extends MediaServiceOptions {
	presigner: UploadPresigner | null;
}

export function createMediaModule(options: MediaModuleOptions) {
	const { presigner, ...serviceOptions } = options;
	const service = createMediaService(presigner, serviceOptions);

	return {
		requestUploads: service.requestUploads,
	};
}

export type MediaModule = ReturnType<typeof createMediaModule>;
