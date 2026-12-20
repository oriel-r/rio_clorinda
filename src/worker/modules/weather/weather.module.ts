import type { Database } from "../../platform/cloudflare/db";
import type { Logger } from "../../platform/cloudflare/logger";
import type { FetchFn } from "../hydrometry/sources/types";
import { createWeatherRepository } from "./weather.repository";
import { createWeatherService } from "./weather.service";

export interface WeatherModuleOptions {
	db: Database;
	now?: () => Date;
	fetchFn?: FetchFn;
	timeoutMs?: number;
	logger?: Logger;
}

export function createWeatherModule(options: WeatherModuleOptions) {
	const repository = createWeatherRepository({
		db: options.db,
		now: options.now,
	});
	const service = createWeatherService({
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

export type WeatherModule = ReturnType<typeof createWeatherModule>;
