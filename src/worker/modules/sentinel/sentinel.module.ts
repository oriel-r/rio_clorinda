import type { Database } from "../../platform/cloudflare/db";
import type { Logger } from "../../platform/cloudflare/logger";
import type { MediaStorage } from "../../platform/cloudflare/r2-storage";
import type { FetchFn } from "../hydrometry/sources/types";
import { createSentinelRepository } from "./sentinel.repository";
import { createSentinelService } from "./sentinel.service";
import type { SentinelProviderClient } from "./sources/types";

export interface SentinelModuleOptions {
	db: Database;
	storage: MediaStorage;
	publicMediaBaseUrl?: string;
	cdseClientId?: string;
	cdseClientSecret?: string;
	provider?: SentinelProviderClient;
	fetchFn?: FetchFn;
	now?: () => Date;
	logger?: Logger;
}

export function createSentinelModule(options: SentinelModuleOptions) {
	const repository = createSentinelRepository({ db: options.db });
	const service = createSentinelService({
		repository,
		storage: options.storage,
		publicMediaBaseUrl: options.publicMediaBaseUrl,
		cdseClientId: options.cdseClientId,
		cdseClientSecret: options.cdseClientSecret,
		provider: options.provider,
		fetchFn: options.fetchFn,
		now: options.now,
		logger: options.logger,
	});

	return {
		service,
		isConfigured: service.isConfigured,
		getProviderName: service.getProviderName,
		getSnapshot: service.getSnapshot,
		getScanImage: service.getScanImage,
		runScheduledSync: service.runScheduledSync,
		refreshDueSourcesIfStale: service.refreshDueSourcesIfStale,
		runManualSync: service.runManualSync,
	};
}

export type SentinelModule = ReturnType<typeof createSentinelModule>;
