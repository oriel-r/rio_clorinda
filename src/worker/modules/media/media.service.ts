import {
	IMAGE_CONTENT_TYPE_EXTENSIONS,
	type PresignedUploadRequest,
	type PresignedUploadResponse,
} from "../../../shared/media";
import type { UploadPresigner } from "../../platform/cloudflare/r2-presigner";

export class MediaNotConfiguredError extends Error {
	constructor() {
		super("Media uploads are not configured");
		this.name = "MediaNotConfiguredError";
	}
}

export interface MediaServiceOptions {
	generateId?: () => string;
}

export function createMediaService(
	presigner: UploadPresigner | null,
	options: MediaServiceOptions = {},
) {
	const generateId = options.generateId ?? (() => crypto.randomUUID());

	return {
		async requestUploads(
			input: PresignedUploadRequest,
		): Promise<PresignedUploadResponse> {
			if (!presigner) {
				throw new MediaNotConfiguredError();
			}
			const uploads = await Promise.all(
				input.items.map(async (item) => {
					const key = `pending/${generateId()}.${IMAGE_CONTENT_TYPE_EXTENSIONS[item.contentType]}`;
					const signed = await presigner.presignPut({
						key,
						contentType: item.contentType,
					});
					return {
						key,
						url: signed.url,
						method: "PUT" as const,
						contentType: item.contentType,
						expiresAt: signed.expiresAt.toISOString(),
					};
				}),
			);
			return { uploads };
		},
	};
}

export type MediaService = ReturnType<typeof createMediaService>;
