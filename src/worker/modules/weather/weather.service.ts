import { z } from "zod";
import {
	computeAutomaticStormAlert,
	selectRelevantWeatherAlerts,
	sortWeatherAlertsBySeverity,
	WEATHER_CITY_CATALOG,
	weatherAlertSchema,
	type WeatherAlert,
	type WeatherCitySnapshot,
	type WeatherRainfall,
	type WeatherSnapshotResponse,
	weatherSnapshotResponseSchema,
} from "../../../shared/weather";
import { createLogger, type Logger } from "../../platform/cloudflare/logger";
import type { FetchFn } from "../hydrometry/sources/types";
import { fetchDmhAsuncionAlerts } from "./sources/dmh-alerts";
import {
	fetchOpenMeteoForecast,
	openMeteoCityPayloadSchema,
	type OpenMeteoCityPayload,
} from "./sources/open-meteo";
import {
	DMH_GAUGE_MAX_AGE_MS,
	fetchDmhAsuncionRainGauge,
	fetchInaClorindaRainGauge,
	INA_GAUGE_MAX_AGE_MS,
} from "./sources/rain-gauges";
import { fetchSmnClorindaAlerts } from "./sources/smn-alerts";
import type {
	CityOfficialAlertsUpdate,
	CityOpenMeteoUpdate,
	CityRainGaugeUpdate,
	WeatherRepository,
} from "./weather.repository";
import type {
	WeatherCityRow,
	WeatherSourceStateRow,
	WeatherSyncRunStatus,
	WeatherSyncTrigger,
} from "./weather.schema";

export const WEATHER_SYNC_SOURCE_IDS = [
	"open-meteo",
	"official-alerts",
	"rain-gauges",
] as const;
export type WeatherSyncSourceId = (typeof WEATHER_SYNC_SOURCE_IDS)[number];

interface SourceScheduleConfig {
	cadenceMs: number;
	maxBackoffMs: number;
	leaseMs: number;
}

const MINUTE_MS = 60_000;
const MAX_ERROR_SUMMARY_LENGTH = 1000;

const SOURCE_SCHEDULE_CONFIG: Record<
	WeatherSyncSourceId,
	SourceScheduleConfig
> = {
	"open-meteo": {
		cadenceMs: 15 * MINUTE_MS,
		maxBackoffMs: 60 * MINUTE_MS,
		leaseMs: MINUTE_MS,
	},
	"official-alerts": {
		cadenceMs: 15 * MINUTE_MS,
		maxBackoffMs: 60 * MINUTE_MS,
		leaseMs: MINUTE_MS,
	},
	"rain-gauges": {
		cadenceMs: 30 * MINUTE_MS,
		maxBackoffMs: 120 * MINUTE_MS,
		leaseMs: MINUTE_MS,
	},
};

export interface WeatherSyncResult {
	trigger: WeatherSyncTrigger;
	startedAt: string;
	completedAt: string;
	status: WeatherSyncRunStatus;
	succeededCount: number;
	failedCount: number;
	sourceIds: WeatherSyncSourceId[];
}

export interface WeatherServiceOptions {
	repository: WeatherRepository;
	now?: () => Date;
	fetchFn?: FetchFn;
	timeoutMs?: number;
	logger?: Logger;
}

const weatherAlertsArraySchema = z.array(weatherAlertSchema);

function computeNextAttemptDelayMs(
	config: SourceScheduleConfig,
	consecutiveFailures: number,
): number {
	if (consecutiveFailures <= 0) {
		return config.cadenceMs;
	}
	const exponential = config.cadenceMs * 2 ** (consecutiveFailures - 1);
	return Math.min(exponential, config.maxBackoffMs);
}

function isSourceStateDue(
	state: WeatherSourceStateRow | undefined,
	nowMs: number,
): boolean {
	if (!state || state.nextAttemptAt === null) {
		return true;
	}
	const nextAttemptMs = Date.parse(state.nextAttemptAt);
	return !Number.isFinite(nextAttemptMs) || nextAttemptMs <= nowMs;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function parseCachedOpenMeteo(
	raw: string | null,
): OpenMeteoCityPayload | null {
	if (!raw) {
		return null;
	}
	try {
		const parsed = openMeteoCityPayloadSchema.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

function parseNonExpiredOfficialAlerts(
	raw: string | null,
	nowMs: number,
): WeatherAlert[] {
	if (!raw) {
		return [];
	}
	try {
		const parsed = weatherAlertsArraySchema.safeParse(JSON.parse(raw));
		if (!parsed.success) {
			return [];
		}
		return parsed.data.filter((alert) => {
			if (!alert.expiresAt) {
				return true;
			}
			const expiresMs = Date.parse(alert.expiresAt);
			return !Number.isFinite(expiresMs) || expiresMs > nowMs;
		});
	} catch {
		return [];
	}
}

function isGaugeFresh(row: WeatherCityRow, nowMs: number): boolean {
	if (
		row.gaugeRain24hMm === null ||
		row.gaugeRainSource === null ||
		row.gaugeRainObservedAt === null
	) {
		return false;
	}
	const observedMs = Date.parse(row.gaugeRainObservedAt);
	if (!Number.isFinite(observedMs)) {
		return false;
	}
	const maxAgeMs =
		row.gaugeRainSource === "dmh_py"
			? DMH_GAUGE_MAX_AGE_MS
			: INA_GAUGE_MAX_AGE_MS;
	const ageMs = nowMs - observedMs;
	return ageMs >= -3_600_000 && ageMs <= maxAgeMs;
}

function toCitySnapshot(
	entry: (typeof WEATHER_CITY_CATALOG)[number],
	row: WeatherCityRow | undefined,
	nowMs: number,
): WeatherCitySnapshot {
	const coordinates: [number, number] = [
		entry.coordinates[0],
		entry.coordinates[1],
	];
	if (!row) {
		return {
			id: entry.id,
			name: entry.name,
			country: entry.country,
			coordinates,
			current: null,
			rainfall: null,
			dailyForecast: [],
			alerts: [],
			forecastAlerts: [],
			syncStatus: "pending",
			lastError: null,
			fetchedAt: null,
		};
	}

	const openMeteo = parseCachedOpenMeteo(row.openMeteoJson);
	const allOfficialAlerts = parseNonExpiredOfficialAlerts(
		row.officialAlertsJson,
		nowMs,
	);
	const officialAlerts = selectRelevantWeatherAlerts(allOfficialAlerts, nowMs);

	let rainfall: WeatherRainfall | null = null;
	if (openMeteo) {
		const useGauge = isGaugeFresh(row, nowMs);
		rainfall = {
			fallen24hMm: useGauge
				? (row.gaugeRain24hMm as number)
				: openMeteo.openMeteoFallen24hMm,
			fallen24hSource: useGauge
				? (row.gaugeRainSource as "ina_alerta5" | "dmh_py")
				: "open_meteo",
			fallen24hStationName: useGauge ? row.gaugeRainStationName : null,
			fallen24hObservedAt: useGauge ? row.gaugeRainObservedAt : null,
			forecastTodayMm: openMeteo.forecastTodayMm,
			forecastTodayProbabilityPct: openMeteo.forecastTodayProbabilityPct,
			forecastTomorrowMm: openMeteo.forecastTomorrowMm,
			forecastTomorrowProbabilityPct: openMeteo.forecastTomorrowProbabilityPct,
		};
	}

	const automaticAlert = computeAutomaticStormAlert({
		cityId: entry.id,
		current: openMeteo?.current ?? null,
		rainfall,
		dailyForecast: openMeteo?.dailyForecast ?? [],
		officialAlerts,
	});

	const alerts = sortWeatherAlertsBySeverity(
		automaticAlert ? [...officialAlerts, automaticAlert] : officialAlerts,
		nowMs,
	);
	const forecastAlerts = sortWeatherAlertsBySeverity(
		automaticAlert ? [...allOfficialAlerts, automaticAlert] : allOfficialAlerts,
		nowMs,
	);

	return {
		id: entry.id,
		name: entry.name,
		country: entry.country,
		coordinates,
		current: openMeteo?.current ?? null,
		rainfall,
		dailyForecast: openMeteo?.dailyForecast ?? [],
		alerts,
		forecastAlerts,
		syncStatus: row.syncStatus,
		lastError: row.lastError,
		fetchedAt: row.openMeteoFetchedAt ?? row.updatedAt,
	};
}

export function createWeatherService(options: WeatherServiceOptions) {
	const { repository } = options;
	const nowFn = options.now ?? (() => new Date());
	const logger = options.logger ?? createLogger(["weather", "service"]);

	const executeSources = async (
		trigger: WeatherSyncTrigger,
		sourceIds: readonly WeatherSyncSourceId[],
		startedAtDate: Date,
	): Promise<{
		result: WeatherSyncResult;
		sourceSucceeded: Record<WeatherSyncSourceId, boolean>;
	}> => {
		const startedAt = startedAtDate.toISOString();
		const sourceSet = new Set(sourceIds);
		const clientOptions = {
			fetchFn: options.fetchFn,
			now: () => startedAtDate,
			timeoutMs: options.timeoutMs,
			logger,
		};

		const openMeteoUpdates: CityOpenMeteoUpdate[] = [];
		const officialAlertUpdates: CityOfficialAlertsUpdate[] = [];
		const rainGaugeUpdates: CityRainGaugeUpdate[] = [];
		const errors: string[] = [];
		let succeededCount = 0;
		let failedCount = 0;

		const sourceSucceeded: Record<WeatherSyncSourceId, boolean> = {
			"open-meteo": false,
			"official-alerts": false,
			"rain-gauges": false,
		};

		const tasks: Promise<void>[] = [];

		if (sourceSet.has("open-meteo")) {
			tasks.push(
				fetchOpenMeteoForecast(clientOptions)
					.then((data) => {
						sourceSucceeded["open-meteo"] = true;
						succeededCount += 1;
						for (const city of WEATHER_CITY_CATALOG) {
							openMeteoUpdates.push({
								cityId: city.id,
								payloadJson: JSON.stringify(data[city.id]),
								fetchedAt: startedAt,
								syncStatus: "ok",
								lastError: null,
							});
						}
					})
					.catch((error) => {
						const msg = errorMessage(error);
						failedCount += 1;
						errors.push(`open-meteo: ${msg}`);
						logger.warn("Open-Meteo weather fetch failed", { error: msg });
						for (const city of WEATHER_CITY_CATALOG) {
							openMeteoUpdates.push({
								cityId: city.id,
								payloadJson: null,
								fetchedAt: startedAt,
								syncStatus: "error",
								lastError: msg,
							});
						}
					}),
			);
		}

		if (sourceSet.has("official-alerts")) {
			tasks.push(
				Promise.allSettled([
					fetchSmnClorindaAlerts(clientOptions),
					fetchDmhAsuncionAlerts(clientOptions),
				]).then(([smnResult, dmhResult]) => {
					let anyOk = false;
					if (smnResult.status === "fulfilled") {
						anyOk = true;
						officialAlertUpdates.push({
							cityId: "clorinda",
							alertsJson: JSON.stringify(smnResult.value),
							fetchedAt: startedAt,
						});
					} else {
						const msg = errorMessage(smnResult.reason);
						errors.push(`smn-alerts: ${msg}`);
						logger.warn("SMN alerts fetch failed", { error: msg });
					}
					if (dmhResult.status === "fulfilled") {
						anyOk = true;
						officialAlertUpdates.push({
							cityId: "asuncion",
							alertsJson: JSON.stringify(dmhResult.value),
							fetchedAt: startedAt,
						});
					} else {
						const msg = errorMessage(dmhResult.reason);
						errors.push(`dmh-alerts: ${msg}`);
						logger.warn("DMH alerts fetch failed", { error: msg });
					}
					if (anyOk) {
						sourceSucceeded["official-alerts"] = true;
						succeededCount += 1;
					} else {
						failedCount += 1;
					}
				}),
			);
		}

		if (sourceSet.has("rain-gauges")) {
			tasks.push(
				Promise.allSettled([
					fetchInaClorindaRainGauge(clientOptions),
					fetchDmhAsuncionRainGauge(clientOptions),
				]).then(([inaResult, dmhResult]) => {
					let anyOk = false;
					if (inaResult.status === "fulfilled") {
						anyOk = true;
						rainGaugeUpdates.push({
							cityId: "clorinda",
							reading: inaResult.value,
							fetchedAt: startedAt,
						});
					} else {
						const msg = errorMessage(inaResult.reason);
						errors.push(`ina-rain-gauge: ${msg}`);
						logger.warn("INA rain gauge fetch failed", { error: msg });
					}
					if (dmhResult.status === "fulfilled") {
						anyOk = true;
						rainGaugeUpdates.push({
							cityId: "asuncion",
							reading: dmhResult.value,
							fetchedAt: startedAt,
						});
					} else {
						const msg = errorMessage(dmhResult.reason);
						errors.push(`dmh-rain-gauge: ${msg}`);
						logger.warn("DMH rain gauge fetch failed", { error: msg });
					}
					if (anyOk) {
						sourceSucceeded["rain-gauges"] = true;
						succeededCount += 1;
					} else {
						failedCount += 1;
					}
				}),
			);
		}

		await Promise.all(tasks);

		const completedAtDate = nowFn();
		const completedAt = completedAtDate.toISOString();
		const status: WeatherSyncRunStatus =
			failedCount === 0 ? "ok" : succeededCount > 0 ? "partial" : "error";
		const errorSummary =
			errors.length > 0
				? errors.join("; ").slice(0, MAX_ERROR_SUMMARY_LENGTH)
				: null;

		await repository.persistUpdates({
			openMeteoUpdates,
			officialAlertUpdates,
			rainGaugeUpdates,
			syncRun: {
				trigger,
				status,
				succeededCount,
				failedCount,
				startedAt,
				completedAt,
				errorSummary,
			},
		});

		return {
			result: {
				trigger,
				startedAt,
				completedAt,
				status,
				succeededCount,
				failedCount,
				sourceIds: [...sourceIds],
			},
			sourceSucceeded,
		};
	};

	const runScheduledSync = async (): Promise<WeatherSyncResult | null> => {
		const startedAtDate = nowFn();
		const nowMs = startedAtDate.getTime();
		const nowIso = startedAtDate.toISOString();
		const states = await repository.getAllSourceStates();
		const stateById = new Map(
			states.map((state) => [state.sourceId, state]),
		);

		const candidateSources = WEATHER_SYNC_SOURCE_IDS.filter((sourceId) =>
			isSourceStateDue(stateById.get(sourceId), nowMs),
		);
		if (candidateSources.length === 0) {
			return null;
		}

		const owner = `weather-scheduler:${nowMs}:${Math.random().toString(36).slice(2)}`;
		const claimed: Array<{
			sourceId: WeatherSyncSourceId;
			state: WeatherSourceStateRow;
		}> = [];

		for (const sourceId of candidateSources) {
			const leaseRow = await repository.claimSourceLease({
				sourceId,
				owner,
				nowIso,
				leaseExpiresAtIso: new Date(
					nowMs + SOURCE_SCHEDULE_CONFIG[sourceId].leaseMs,
				).toISOString(),
			});
			if (leaseRow) {
				claimed.push({ sourceId, state: leaseRow });
			}
		}

		if (claimed.length === 0) {
			return null;
		}

		const claimedSourceIds = claimed.map((item) => item.sourceId);
		let outcome: Awaited<ReturnType<typeof executeSources>>;
		try {
			outcome = await executeSources("cron", claimedSourceIds, startedAtDate);
		} catch (error) {
			const failedAtDate = nowFn();
			const failedAtIso = failedAtDate.toISOString();
			for (const item of claimed) {
				const config = SOURCE_SCHEDULE_CONFIG[item.sourceId];
				const consecutiveFailures = item.state.consecutiveFailures + 1;
				await repository.releaseSourceLease({
					sourceId: item.sourceId,
					owner,
					nowIso: failedAtIso,
					succeeded: false,
					consecutiveFailures,
					nextAttemptAtIso: new Date(
						failedAtDate.getTime() +
							computeNextAttemptDelayMs(config, consecutiveFailures),
					).toISOString(),
				});
			}
			throw error;
		}

		const completedAtDate = new Date(outcome.result.completedAt);
		for (const item of claimed) {
			const config = SOURCE_SCHEDULE_CONFIG[item.sourceId];
			const succeeded = outcome.sourceSucceeded[item.sourceId];
			const consecutiveFailures = succeeded
				? 0
				: item.state.consecutiveFailures + 1;
			const nextAttemptAtIso = new Date(
				completedAtDate.getTime() +
					computeNextAttemptDelayMs(config, consecutiveFailures),
			).toISOString();
			await repository.releaseSourceLease({
				sourceId: item.sourceId,
				owner,
				nowIso: outcome.result.completedAt,
				succeeded,
				consecutiveFailures,
				nextAttemptAtIso,
			});
		}

		return outcome.result;
	};

	return {
		async syncLatestData(
			trigger: WeatherSyncTrigger,
		): Promise<WeatherSyncResult> {
			const startedAtDate = nowFn();
			const { result, sourceSucceeded } = await executeSources(
				trigger,
				WEATHER_SYNC_SOURCE_IDS,
				startedAtDate,
			);
			const completedAtDate = new Date(result.completedAt);
			const existingStates = await repository.getAllSourceStates();
			const existingById = new Map(
				existingStates.map((state) => [state.sourceId, state]),
			);
			for (const sourceId of WEATHER_SYNC_SOURCE_IDS) {
				const succeeded = sourceSucceeded[sourceId];
				const previousFailures =
					existingById.get(sourceId)?.consecutiveFailures ?? 0;
				const consecutiveFailures = succeeded ? 0 : previousFailures + 1;
				const delayMs = computeNextAttemptDelayMs(
					SOURCE_SCHEDULE_CONFIG[sourceId],
					consecutiveFailures,
				);
				await repository.recordSourceState({
					sourceId,
					nowIso: result.completedAt,
					succeeded,
					consecutiveFailures,
					nextAttemptAtIso: new Date(
						completedAtDate.getTime() + delayMs,
					).toISOString(),
				});
			}
			return result;
		},

		async runScheduledSync(): Promise<WeatherSyncResult | null> {
			return runScheduledSync();
		},

		async refreshDueSourcesIfStale(): Promise<WeatherSyncResult | null> {
			return runScheduledSync();
		},

		async getSnapshot(): Promise<WeatherSnapshotResponse> {
			const [cityRows, syncMetadata] = await Promise.all([
				repository.getAllCityStates(),
				repository.getSyncMetadata(),
			]);
			const rowsById = new Map(cityRows.map((row) => [row.id, row]));
			const nowDate = nowFn();
			const nowMs = nowDate.getTime();
			const cities = WEATHER_CITY_CATALOG.map((entry) =>
				toCitySnapshot(entry, rowsById.get(entry.id), nowMs),
			);

			return weatherSnapshotResponseSchema.parse({
				generatedAt: nowDate.toISOString(),
				lastSyncAt: syncMetadata.lastSyncAt,
				lastSuccessfulSyncAt: syncMetadata.lastSuccessfulSyncAt,
				cities,
			});
		},
	};
}

export type WeatherService = ReturnType<typeof createWeatherService>;
