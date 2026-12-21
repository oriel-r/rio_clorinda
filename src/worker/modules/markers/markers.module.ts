import { createLogger, type Logger } from "../../platform/cloudflare/logger";
import type { MediaStorage } from "../../platform/cloudflare/r2-storage";
import { createVisionSafeSearchModerator } from "../../platform/cloudflare/vision-safesearch";
import {
	createMarkersModeration,
	type ModerationQueueSender,
} from "./markers.moderation";
import {
	createMarkersRepository,
	type MarkersRepositoryOptions,
} from "./markers.repository";
import { createMarkersService } from "./markers.service";

const defaultModerationLogger = createLogger(["markers", "moderation"]);

export interface MarkersModuleOptions extends MarkersRepositoryOptions {
	storage: MediaStorage;
	publicMediaBaseUrl?: string;
	generateId?: () => string;
	/** Enables quarantine moderation; without it photos are approved inline. */
	visionApiKey?: string;
	moderationQueue?: ModerationQueueSender | null;
	moderationLogger?: Logger;
	fetchFn?: typeof fetch;
}

export function createMarkersModule(options: MarkersModuleOptions) {
	const { db, now, storage, publicMediaBaseUrl, generateId } = options;
	const repository = createMarkersRepository({ db, now });
	const visionApiKey = options.visionApiKey?.trim();
	const service = createMarkersService(repository, {
		storage,
		publicMediaBaseUrl,
		generateId,
		moderationEnabled: Boolean(visionApiKey),
		now,
	});
	const moderation = createMarkersModeration({
		repository,
		storage,
		moderator: visionApiKey
			? createVisionSafeSearchModerator(visionApiKey, {
					fetchFn: options.fetchFn,
				})
			: null,
		queue: options.moderationQueue ?? null,
		logger: options.moderationLogger ?? defaultModerationLogger,
		now,
	});

	return {
		list: service.list,
		create: service.create,
		update: service.update,
		submitResolution: service.submitResolution,
		respondFollowUp: service.respondFollowUp,
		listDueFollowUpCandidates: service.listDueFollowUpCandidates,
		claimFollowUpDispatch: service.claimFollowUpDispatch,
		remove: service.remove,
		getImageContent: service.getImageContent,
		moderatePendingMarker: moderation.moderate,
		sweepPendingModeration: moderation.sweep,
	};
}

export type MarkersModule = ReturnType<typeof createMarkersModule>;
