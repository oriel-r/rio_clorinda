import type { Database } from "../../platform/cloudflare/db";
import type { Logger } from "../../platform/cloudflare/logger";
import { createHydrometryRepository } from "./hydrometry.repository";
import { createHydrometryService } from "./hydrometry.service";
import type { FetchFn } from "./sources/types";

export interface HydrometryModuleOptions {
	db: Database;
	now?: () => Date;
	fetchFn?: FetchFn;
	timeoutMs?: number;
	logger?: Logger;
}

export function createHydrometryModule(options: HydrometryModuleOptions) {
	const repository = createHydrometryRepository({
		db: options.db,
		now: options.now,
	});
	const service = createHydrometryService({
		repository,
		now: options.now,
		fetchFn: options.fetchFn,
		timeoutMs: options.timeoutMs,
		logger: options.logger,
	});

	return {
		service,
		syncLatestData: service.syncLatestData,
		runScheduledSync: service.runScheduledSync,
		refreshDueSourcesIfStale: service.refreshDueSourcesIfStale,
		getSnapshot: service.getSnapshot,
	};
}

export type HydrometryModule = ReturnType<typeof createHydrometryModule>;
