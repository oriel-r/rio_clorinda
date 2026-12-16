import { IMAGE_CONTENT_TYPE_EXTENSIONS } from "../../../shared/media";
import type { Logger } from "../../platform/cloudflare/logger";
import type { MediaStorage } from "../../platform/cloudflare/r2-storage";
import {
	ImageModerationRequestError,
	isSafeSearchFlagged,
	type ImageModerator,
} from "../../platform/cloudflare/vision-safesearch";
import type { MarkersRepository } from "./markers.repository";
import type { MarkerImage } from "./markers.schema";

export const MARKER_MODERATION_MESSAGE_KIND = "moderate-marker";

/** Safety net for markers whose queue message was lost or exhausted retries. */
export const MODERATION_REQUEUE_AFTER_MS = 5 * 60 * 1000;
/** Hidden markers older than this are purged so they cannot hold the map quota forever. */
export const MODERATION_PURGE_AFTER_MS = 24 * 60 * 60 * 1000;

export const MODERATION_SWEEP_BATCH_SIZE = 50;

export interface MarkerModerationMessage {
	kind: typeof MARKER_MODERATION_MESSAGE_KIND;
	markerId: string;
}

export interface ModerationQueueSender {
	send(message: MarkerModerationMessage): Promise<void>;
}

export interface MarkersModerationOptions {
	repository: MarkersRepository;
	storage: MediaStorage;
	moderator: ImageModerator | null;
	queue?: ModerationQueueSender | null;
	logger: Logger;
	now?: () => Date;
}

export type MarkerModerationOutcome = "approved" | "rejected" | "skipped";

export interface PendingMarkerSweepResult {
	requeued: number;
	purged: number;
}

export function isMarkerModerationMessage(
	value: unknown,
): value is MarkerModerationMessage {
	if (!value || typeof value !== "object") {
		return false;
	}
	const candidate = value as Partial<MarkerModerationMessage>;
	return (
		candidate.kind === MARKER_MODERATION_MESSAGE_KIND &&
		typeof candidate.markerId === "string" &&
		candidate.markerId.length > 0
	);
}

export function buildApprovedImageKey(
	image: Pick<MarkerImage, "markerId" | "id" | "contentType">,
): string {
	const extension = IMAGE_CONTENT_TYPE_EXTENSIONS[image.contentType];
	return `markers/${image.markerId}/${image.id}.${extension}`;
}

async function readStoredBytes(
	storage: MediaStorage,
	key: string,
): Promise<Uint8Array | null> {
	const object = await storage.get(key);
	if (!object) {
		return null;
	}
	return new Uint8Array(await new Response(object.body).arrayBuffer());
}

export function createMarkersModeration(options: MarkersModerationOptions) {
	const { repository, storage, moderator, logger } = options;
	const queue = options.queue ?? null;
	const now = options.now ?? (() => new Date());

	async function purge(
		markerId: string,
		keys: string[],
	): Promise<MarkerModerationOutcome> {
		await Promise.allSettled(
			keys.map(async (key) => {
				await storage.delete(key);
			}),
		);
		await repository.purgePendingMarker(markerId);
		return "rejected";
	}

	async function approve(
		markerId: string,
		images: Array<{ image: MarkerImage; bytes: Uint8Array }>,
	): Promise<MarkerModerationOutcome> {
		const keyUpdates: Array<{ id: string; key: string }> = [];
		for (const { image, bytes } of images) {
			const key = buildApprovedImageKey(image);
			await storage.put(
				key,
				new Blob([bytes]).stream(),
				image.contentType,
			);
			keyUpdates.push({ id: image.id, key });
		}
		await repository.approveModeration(
			markerId,
			keyUpdates,
			now().toISOString(),
		);
		await Promise.allSettled(
			images.map(async ({ image }) => {
				await storage.delete(image.key);
			}),
		);
		return "approved";
	}

	return {
		async moderate(markerId: string): Promise<MarkerModerationOutcome> {
			const record = await repository.findForModeration(markerId);
			if (!record) {
				return "skipped";
			}
			if (!moderator) {
				logger.warn("Marker moderation skipped: Vision API key is missing", {
					markerId,
				});
				return "skipped";
			}

			const inspected: Array<{ image: MarkerImage; bytes: Uint8Array }> = [];
			for (const image of record.images) {
				const bytes = await readStoredBytes(storage, image.key);
				if (!bytes) {
					throw new ImageModerationRequestError(
						`Stored image is missing for marker ${markerId}`,
						true,
					);
				}
				let annotation;
				try {
					annotation = await moderator.moderateImage(bytes);
				} catch (cause) {
					if (
						cause instanceof ImageModerationRequestError &&
						!cause.retryable
					) {
						logger.warn("Marker purged after Vision rejected the request", {
							markerId,
							imageId: image.id,
							error: cause.message,
						});
						return await purge(
							markerId,
							record.images.map((entry) => entry.key),
						);
					}
					throw cause;
				}
				const blocked = isSafeSearchFlagged(annotation);
				if (blocked.length > 0) {
					logger.warn("Marker purged after SafeSearch flagged its photos", {
						markerId,
						imageId: image.id,
						blockedCategories: blocked.join(","),
						annotation,
					});
					return await purge(
						markerId,
						record.images.map((entry) => entry.key),
					);
				}
				inspected.push({ image, bytes });
			}

			return await approve(markerId, inspected);
		},
		async sweep(): Promise<PendingMarkerSweepResult> {
			const reference = now();
			const staleBefore = new Date(
				reference.getTime() - MODERATION_REQUEUE_AFTER_MS,
			).toISOString();
			const purgeBefore = new Date(
				reference.getTime() - MODERATION_PURGE_AFTER_MS,
			).toISOString();
			const stale = await repository.listPendingModerationBefore(
				staleBefore,
				MODERATION_SWEEP_BATCH_SIZE,
			);

			let requeued = 0;
			let purged = 0;
			for (const marker of stale) {
				if (marker.createdAt < purgeBefore) {
					const record = await repository.findForModeration(marker.id);
					if (!record) {
						continue;
					}
					await Promise.allSettled(
						record.images.map(async (image) => {
							await storage.delete(image.key);
						}),
					);
					await repository.purgePendingMarker(marker.id);
					purged += 1;
					logger.warn("Stale pending marker purged", {
						markerId: marker.id,
						createdAt: marker.createdAt,
					});
					continue;
				}
				if (!queue || !moderator) {
					continue;
				}
				try {
					await queue.send({
						kind: MARKER_MODERATION_MESSAGE_KIND,
						markerId: marker.id,
					});
					requeued += 1;
				} catch (cause) {
					logger.error("Failed to re-enqueue pending marker", {
						markerId: marker.id,
						error: cause instanceof Error ? cause.message : String(cause),
					});
				}
			}
			return { requeued, purged };
		},
	};
}

export type MarkersModeration = ReturnType<typeof createMarkersModeration>;
