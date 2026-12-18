import {
	computeTrendDirection,
	getUpstreamStationForRiver,
	type HydrometryReading,
	type HydrometryReferenceLevel,
	type HydrometrySnapshotResponse,
	hydrometrySnapshotResponseSchema,
	type HydrometryStationSnapshot,
	type HydrometryTrendPoint,
	type HydrometryUpstreamTrend,
	type ReadonlyStationCatalogEntry,
	RIVER_IDS,
	STATION_CATALOG,
	STATION_CATALOG_BY_ID,
	type StationSyncStatus,
	UPSTREAM_TREND_RANGE_DAYS,
} from "../../../shared/hydrometry";
import { createLogger, type Logger } from "../../platform/cloudflare/logger";
import type {
	HydrometryRepository,
	UpsertStationStateInput,
	UpsertTrendPointInput,
} from "./hydrometry.repository";
import type {
	HydrometrySourceStateRow,
	HydrometryStationRow,
	HydrometrySyncRunStatus,
	HydrometrySyncTrigger,
	HydrometryTrendPointRow,
} from "./hydrometry.schema";
import {
	ingestHydrometrySources,
	type HydrometryIngestionBatch,
	type HydrometryIngestionTargets,
	isFloodRiseApproaching,
	PNA_MAX_OBSERVATION_AGE_MS,
	roundMeters,
} from "./normalizer";
import type { FetchFn } from "./sources/types";

const MS_PER_DAY = 86_400_000;
const MAX_ERROR_SUMMARY_LENGTH = 1000;

export interface HydrometrySyncStationStatus {
	stationId: string;
	syncStatus: StationSyncStatus;
	error: string | null;
}

export interface HydrometrySyncResult {
	trigger: HydrometrySyncTrigger;
	startedAt: string;
	completedAt: string;
	status: HydrometrySyncRunStatus;
	totalStations: number;
	succeededCount: number;
	failedCount: number;
	stationStatuses: HydrometrySyncStationStatus[];
	sourceIds?: HydrometrySyncSourceId[];
}

export interface HydrometryServiceOptions {
	repository: HydrometryRepository;
	now?: () => Date;
	fetchFn?: FetchFn;
	timeoutMs?: number;
	logger?: Logger;
}

function computeSevenDayWindowBoundaries(now: Date): {
	nowIso: string;
	instantCutoffIso: string;
	dayCutoffIso: string;
	dayEndIso: string;
} {
	const nowMs = now.getTime();
	const instantStartMs = nowMs - UPSTREAM_TREND_RANGE_DAYS * MS_PER_DAY;
	const dayStartDate = new Date(instantStartMs);
	const dayCutoffMs = Date.UTC(
		dayStartDate.getUTCFullYear(),
		dayStartDate.getUTCMonth(),
		dayStartDate.getUTCDate(),
		0,
		0,
		0,
		0,
	);
	const dayEndMs = Date.UTC(
		now.getUTCFullYear(),
		now.getUTCMonth(),
		now.getUTCDate(),
		23,
		59,
		59,
		999,
	);

	return {
		nowIso: now.toISOString(),
		instantCutoffIso: new Date(instantStartMs).toISOString(),
		dayCutoffIso: new Date(dayCutoffMs).toISOString(),
		dayEndIso: new Date(dayEndMs).toISOString(),
	};
}

function isFreshCachedPnaObservation(
	row: HydrometryStationRow | undefined,
	nowDate: Date,
): boolean {
	if (!row || row.observedAt === null) {
		return false;
	}
	const observedAtMs = Date.parse(row.observedAt);
	if (!Number.isFinite(observedAtMs)) {
		return false;
	}
	return nowDate.getTime() - observedAtMs <= PNA_MAX_OBSERVATION_AGE_MS;
}

function getUpstreamStations(): ReadonlyStationCatalogEntry[] {
	return RIVER_IDS.map((river) => getUpstreamStationForRiver(river)).filter(
		(entry): entry is ReadonlyStationCatalogEntry => entry !== undefined,
	);
}

function toReadingFromRow(row: HydrometryStationRow): HydrometryReading | null {
	if (
		row.levelMeters === null ||
		row.rawValue === null ||
		row.rawUnit === null ||
		row.floodStatus === null ||
		row.observedAt === null ||
		row.fetchedAt === null ||
		row.timePrecision === null
	) {
		return null;
	}

	return {
		levelMeters: row.levelMeters,
		rawValue: row.rawValue,
		rawUnit: row.rawUnit,
		dailyDeltaMeters: row.dailyDeltaMeters,
		deltaPeriodHours: row.deltaPeriodHours,
		qualityWarning: row.qualityWarning,
		floodStatus: row.floodStatus,
		alertMarginMeters: row.alertMarginMeters,
		alertLevelMeters: row.alertLevelMeters,
		evacuationLevelMeters: row.evacuationLevelMeters,
		lowWaterLevelMeters: row.lowWaterLevelMeters,
		observedAt: row.observedAt,
		fetchedAt: row.fetchedAt,
		timePrecision: row.timePrecision,
	};
}

function toStationSnapshot(
	entry: ReadonlyStationCatalogEntry,
	row: HydrometryStationRow | undefined,
): HydrometryStationSnapshot {
	const coordinates: [number, number] = [
		entry.coordinates[0],
		entry.coordinates[1],
	];

	if (!row) {
		return {
			id: entry.id,
			name: entry.name,
			river: entry.river,
			country: entry.country,
			agency: entry.agency,
			role: entry.role,
			coordinates,
			scaleSystem: entry.scaleSystem,
			isProxied: entry.isProxied,
			proxySourceStationId: entry.proxySourceStationId,
			proxyNote: entry.proxyNote,
			reading: null,
			syncStatus: "pending",
			lastError: null,
		};
	}

	return {
		id: entry.id,
		name: entry.name,
		river: entry.river,
		country: entry.country,
		agency: entry.agency,
		role: entry.role,
		coordinates,
		scaleSystem: entry.scaleSystem,
		isProxied: entry.isProxied,
		proxySourceStationId: entry.proxySourceStationId,
		proxyNote: entry.proxyNote,
		reading: toReadingFromRow(row),
		syncStatus: row.syncStatus,
		lastError: row.lastError,
	};
}

function buildUpstreamTrend(
	entry: ReadonlyStationCatalogEntry,
	rows: readonly HydrometryTrendPointRow[],
	windowBounds: ReturnType<typeof computeSevenDayWindowBoundaries>,
): HydrometryUpstreamTrend {
	const points: HydrometryTrendPoint[] = rows
		.filter((row) =>
			row.timePrecision === "day"
				? row.observedAt >= windowBounds.dayCutoffIso &&
					row.observedAt <= windowBounds.dayEndIso
				: row.observedAt >= windowBounds.instantCutoffIso &&
					row.observedAt <= windowBounds.nowIso,
		)
		.map((row) => ({
			observedAt: row.observedAt,
			levelMeters: row.levelMeters,
		}));

	const latestLevelMeters =
		points.length > 0 ? points[points.length - 1].levelMeters : null;
	const earliestLevelMeters = points.length > 0 ? points[0].levelMeters : null;
	const deltaMeters =
		points.length >= 2 &&
		latestLevelMeters !== null &&
		earliestLevelMeters !== null
			? roundMeters(latestLevelMeters - earliestLevelMeters)
			: points.length === 1
				? 0
				: null;
	const trendDirection =
		deltaMeters !== null ? computeTrendDirection(deltaMeters) : null;
	const floodRiseApproaching = isFloodRiseApproaching({
		latestLevelMeters,
		deltaMeters,
		trendDirection,
		alertLevelMeters: entry.alertLevelMeters,
	});

	return {
		river: entry.river,
		stationId: entry.id,
		stationName: entry.name,
		country: entry.country,
		agency: entry.agency,
		coordinates: [entry.coordinates[0], entry.coordinates[1]],
		scaleSystem: entry.scaleSystem,
		rangeDays: UPSTREAM_TREND_RANGE_DAYS,
		latestLevelMeters,
		earliestLevelMeters,
		deltaMeters,
		trendDirection,
		floodRiseApproaching,
		alertLevelMeters: entry.alertLevelMeters,
		evacuationLevelMeters: entry.evacuationLevelMeters,
		points,
	};
}

export const HYDROMETRY_SYNC_SOURCE_IDS = [
	"pna",
	"ina-recent",
	"ina-full",
	"dmh-index",
	"dmh-concepcion",
] as const;
export type HydrometrySyncSourceId =
	(typeof HYDROMETRY_SYNC_SOURCE_IDS)[number];

interface SourceScheduleConfig {
	cadenceMs: number;
	maxBackoffMs: number;
	leaseMs: number;
	stationIds: readonly string[];
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const INA_RECENT_WINDOW_DAYS = 2;
const INA_FULL_WINDOW_DAYS = 8;
const DMH_CONCEPCION_STATION_ID = "dmh-concepcion";
const PNA_STATION_ID = "ina-puerto-pilcomayo-pna";

const PNA_SOURCE_STATION_IDS = [PNA_STATION_ID] as const;
const INA_SOURCE_STATION_IDS = STATION_CATALOG.filter(
	(entry) =>
		!entry.isProxied &&
		entry.agency === "ina_alerta5" &&
		entry.id !== PNA_STATION_ID,
).map((entry) => entry.id);
const DMH_INDEX_SOURCE_STATION_IDS = STATION_CATALOG.filter(
	(entry) =>
		entry.agency === "dmh_py" && entry.id !== DMH_CONCEPCION_STATION_ID,
).map((entry) => entry.id);
const DMH_CONCEPCION_SOURCE_STATION_IDS = [DMH_CONCEPCION_STATION_ID] as const;

const SOURCE_SCHEDULE_CONFIG: Record<
	HydrometrySyncSourceId,
	SourceScheduleConfig
> = {
	pna: {
		cadenceMs: 15 * MINUTE_MS,
		maxBackoffMs: 30 * MINUTE_MS,
		leaseMs: 90_000,
		stationIds: PNA_SOURCE_STATION_IDS,
	},
	"ina-recent": {
		cadenceMs: 5 * MINUTE_MS,
		maxBackoffMs: 30 * MINUTE_MS,
		leaseMs: 90_000,
		stationIds: INA_SOURCE_STATION_IDS,
	},
	"ina-full": {
		cadenceMs: 6 * HOUR_MS,
		maxBackoffMs: 12 * HOUR_MS,
		leaseMs: 3 * MINUTE_MS,
		stationIds: INA_SOURCE_STATION_IDS,
	},
	"dmh-index": {
		cadenceMs: 10 * MINUTE_MS,
		maxBackoffMs: 60 * MINUTE_MS,
		leaseMs: 90_000,
		stationIds: DMH_INDEX_SOURCE_STATION_IDS,
	},
	"dmh-concepcion": {
		cadenceMs: 2 * HOUR_MS,
		maxBackoffMs: 6 * HOUR_MS,
		leaseMs: 2 * MINUTE_MS,
		stationIds: DMH_CONCEPCION_SOURCE_STATION_IDS,
	},
};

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
	state: HydrometrySourceStateRow | undefined,
	nowMs: number,
): boolean {
	if (!state || state.nextAttemptAt === null) {
		return true;
	}
	const nextAttemptMs = Date.parse(state.nextAttemptAt);
	return !Number.isFinite(nextAttemptMs) || nextAttemptMs <= nowMs;
}

function buildTargetsForSources(
	sourceIds: readonly HydrometrySyncSourceId[],
): HydrometryIngestionTargets {
	const sourceSet = new Set(sourceIds);
	return {
		pna: sourceSet.has("pna"),
		ina: sourceSet.has("ina-recent") || sourceSet.has("ina-full"),
		inaWindowDays: sourceSet.has("ina-full")
			? INA_FULL_WINDOW_DAYS
			: INA_RECENT_WINDOW_DAYS,
		dmhIndex: sourceSet.has("dmh-index"),
		dmhConcepcion: sourceSet.has("dmh-concepcion"),
	};
}

export function createHydrometryService(options: HydrometryServiceOptions) {
	const { repository } = options;
	const nowFn = options.now ?? (() => new Date());
	const logger = options.logger ?? createLogger(["hydrometry", "service"]);

	const persistIngestionBatch = async (
		trigger: HydrometrySyncTrigger,
		startedAtDate: Date,
		batch: HydrometryIngestionBatch,
	): Promise<HydrometrySyncResult> => {
		const startedAt = startedAtDate.toISOString();
		const upstreamStations = getUpstreamStations();
		const upstreamStationIds = new Set(
			upstreamStations.map((station) => station.id),
		);

		const existingRows = await repository.getAllStationStates();
		const existingById = new Map(existingRows.map((row) => [row.id, row]));
		const stationUpdates: UpsertStationStateInput[] = batch.stationResults.map(
			(result) => {
				const succeeded =
					result.syncStatus === "ok" && result.reading !== null;
				const cachedRow = existingById.get(result.station.id);
				const keepFreshCachedReading =
					!succeeded &&
					result.station.id === PNA_STATION_ID &&
					isFreshCachedPnaObservation(cachedRow, startedAtDate);

				if (keepFreshCachedReading) {
					logger.warn(
						"Hydrometry sync failed; keeping fresh cached PNA reading",
						{
							stationId: result.station.id,
							error: result.error ?? "Upstream fetch failed",
							observedAt: cachedRow?.observedAt ?? null,
						},
					);
				} else if (!succeeded) {
					logger.warn("Hydrometry station sync failed", {
						stationId: result.station.id,
						error: result.error ?? "Upstream fetch failed",
						usedFallback: result.usedFallback,
					});
				}

				return {
					stationId: result.station.id,
					syncStatus: succeeded || keepFreshCachedReading ? "ok" : "error",
					lastError:
						succeeded || keepFreshCachedReading
							? null
							: (result.error ?? "Upstream fetch failed"),
					reading: succeeded ? result.reading : null,
					updatedAt: batch.fetchedAt,
				};
			},
		);

		const trendPoints: UpsertTrendPointInput[] = [];
		const pruneStationIds: string[] = [];
		for (const result of batch.stationResults) {
			if (
				!upstreamStationIds.has(result.station.id) ||
				result.syncStatus !== "ok" ||
				result.reading === null
			) {
				continue;
			}
			pruneStationIds.push(result.station.id);
			if (result.trendPoints.length === 0) {
				continue;
			}
			const { timePrecision } = result.reading;
			for (const point of result.trendPoints) {
				trendPoints.push({
					stationId: result.station.id,
					observedAt: point.observedAt,
					levelMeters: point.levelMeters,
					timePrecision,
					updatedAt: batch.fetchedAt,
				});
			}
		}

		const { instantCutoffIso, dayCutoffIso } =
			computeSevenDayWindowBoundaries(startedAtDate);

		const status: HydrometrySyncRunStatus =
			batch.failedCount === 0
				? "ok"
				: batch.succeededCount > 0
					? "partial"
					: "error";

		const failedMessages = batch.stationResults
			.filter((result) => result.syncStatus !== "ok")
			.map(
				(result) =>
					`${result.station.id}: ${result.error ?? "Unknown error"}`,
			);
		const errorSummary =
			failedMessages.length > 0
				? failedMessages.join("; ").slice(0, MAX_ERROR_SUMMARY_LENGTH)
				: null;

		const completedAtDate = nowFn();
		const completedAt = completedAtDate.toISOString();

		await repository.persistSyncBatch({
			stationUpdates,
			trendPoints,
			pruneCutoffs: {
				instantCutoffIso,
				dayCutoffIso,
				allowedUpstreamStationIds: Array.from(upstreamStationIds),
				pruneStationIds,
			},
			syncRun: {
				trigger,
				status,
				succeededCount: batch.succeededCount,
				failedCount: batch.failedCount,
				startedAt,
				completedAt,
				errorSummary,
			},
		});

		const persistedRows = await repository.getAllStationStates();
		const persistedById = new Map(
			persistedRows.map((row) => [row.id, row]),
		);

		const stationStatuses: HydrometrySyncStationStatus[] =
			batch.stationResults.map((result) => {
				const persisted = persistedById.get(result.station.id);
				return {
					stationId: result.station.id,
					syncStatus: persisted?.syncStatus ?? result.syncStatus,
					error: result.error,
				};
			});

		return {
			trigger,
			startedAt,
			completedAt,
			status,
			totalStations: batch.stationResults.length,
			succeededCount: batch.succeededCount,
			failedCount: batch.failedCount,
			stationStatuses,
		};
	};

	const isSourceResultSuccessful = (
		sourceId: HydrometrySyncSourceId,
		batch: HydrometryIngestionBatch,
	): boolean => {
		const resultsByStationId = new Map(
			batch.stationResults.map((result) => [result.station.id, result]),
		);
		return SOURCE_SCHEDULE_CONFIG[sourceId].stationIds.every((stationId) => {
			const result = resultsByStationId.get(stationId);
			return (
				result !== undefined &&
				result.syncStatus === "ok" &&
				result.reading !== null
			);
		});
	};

	const recordSourceStatesFromFullBatch = async (
		batch: HydrometryIngestionBatch,
		completedAtDate: Date,
	): Promise<void> => {
		const existingStates = await repository.getAllSourceStates();
		const existingById = new Map(
			existingStates.map((state) => [state.sourceId, state]),
		);
		for (const sourceId of HYDROMETRY_SYNC_SOURCE_IDS) {
			const succeeded = isSourceResultSuccessful(sourceId, batch);
			const previousFailures =
				existingById.get(sourceId)?.consecutiveFailures ?? 0;
			const consecutiveFailures = succeeded ? 0 : previousFailures + 1;
			const delayMs = computeNextAttemptDelayMs(
				SOURCE_SCHEDULE_CONFIG[sourceId],
				consecutiveFailures,
			);
			await repository.recordSourceState({
				sourceId,
				nowIso: completedAtDate.toISOString(),
				succeeded,
				consecutiveFailures,
				nextAttemptAtIso: new Date(
					completedAtDate.getTime() + delayMs,
				).toISOString(),
			});
		}
	};

	const runScheduledSync = async (): Promise<HydrometrySyncResult | null> => {
		const startedAtDate = nowFn();
		const nowMs = startedAtDate.getTime();
		const nowIso = startedAtDate.toISOString();
		const states = await repository.getAllSourceStates();
		const stateById = new Map(
			states.map((state) => [state.sourceId, state]),
		);
		const candidateSources = HYDROMETRY_SYNC_SOURCE_IDS.filter((sourceId) =>
			isSourceStateDue(stateById.get(sourceId), nowMs),
		);
		if (candidateSources.length === 0) {
			return null;
		}

		const owner = `scheduler:${nowMs}:${Math.random().toString(36).slice(2)}`;
		const claimed: Array<{
			sourceId: HydrometrySyncSourceId;
			state: HydrometrySourceStateRow;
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
		let batch: HydrometryIngestionBatch;
		try {
			batch = await ingestHydrometrySources({
				fetchFn: options.fetchFn,
				now: () => startedAtDate,
				timeoutMs: options.timeoutMs,
				logger,
				targets: buildTargetsForSources(claimedSourceIds),
			});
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

		let result: HydrometrySyncResult;
		try {
			result = await persistIngestionBatch("cron", startedAtDate, batch);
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
		const completedAtDate = new Date(result.completedAt);
		for (const item of claimed) {
			const config = SOURCE_SCHEDULE_CONFIG[item.sourceId];
			const succeeded = isSourceResultSuccessful(item.sourceId, batch);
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
				nowIso: result.completedAt,
				succeeded,
				consecutiveFailures,
				nextAttemptAtIso,
			});
			logger.info("Hydrometry source sync completed", {
				sourceId: item.sourceId,
				succeeded,
				consecutiveFailures,
				nextAttemptAt: nextAttemptAtIso,
			});
		}

		return {
			...result,
			sourceIds: claimedSourceIds,
		};
	};

	return {
		async syncLatestData(
			trigger: HydrometrySyncTrigger,
		): Promise<HydrometrySyncResult> {
			const startedAtDate = nowFn();
			const batch = await ingestHydrometrySources({
				fetchFn: options.fetchFn,
				now: () => startedAtDate,
				timeoutMs: options.timeoutMs,
				logger,
			});
			const result = await persistIngestionBatch(
				trigger,
				startedAtDate,
				batch,
			);
			await recordSourceStatesFromFullBatch(
				batch,
				new Date(result.completedAt),
			);
			return result;
		},

		async runScheduledSync(): Promise<HydrometrySyncResult | null> {
			return runScheduledSync();
		},

		async refreshDueSourcesIfStale(): Promise<HydrometrySyncResult | null> {
			const states = await repository.getAllSourceStates();
			if (states.length === 0) {
				return null;
			}
			return runScheduledSync();
		},

		async getSnapshot(): Promise<HydrometrySnapshotResponse> {
			const upstreamStations = getUpstreamStations();
			const upstreamStationIds = upstreamStations.map((station) => station.id);

			const [stationRows, syncMetadata, trendRows, referenceLevelRows] =
				await Promise.all([
					repository.getAllStationStates(),
					repository.getSyncMetadata(),
					repository.getTrendPointsForStations(upstreamStationIds),
					repository.getReferenceLevels(),
				]);

			const rowsByStationId = new Map(
				stationRows.map((row) => [row.id, row]),
			);
			const trendRowsByStationId = new Map<string, HydrometryTrendPointRow[]>();
			for (const row of trendRows) {
				const existing = trendRowsByStationId.get(row.stationId);
				if (existing) {
					existing.push(row);
				} else {
					trendRowsByStationId.set(row.stationId, [row]);
				}
			}

			const nowDate = nowFn();
			const windowBounds = computeSevenDayWindowBoundaries(nowDate);

			const stations = STATION_CATALOG.map((entry) =>
				toStationSnapshot(entry, rowsByStationId.get(entry.id)),
			);

			const upstreamTrends = upstreamStations.map((entry) => {
				const stationRow = rowsByStationId.get(entry.id);
				const staleFetchedAtMs =
					stationRow?.syncStatus === "stale" && stationRow.fetchedAt !== null
						? Date.parse(stationRow.fetchedAt)
						: Number.NaN;
				const trendWindowBounds = Number.isFinite(staleFetchedAtMs)
					? computeSevenDayWindowBoundaries(new Date(staleFetchedAtMs))
					: windowBounds;

				return buildUpstreamTrend(
					entry,
					trendRowsByStationId.get(entry.id) ?? [],
					trendWindowBounds,
				);
			});

			const referenceLevels: HydrometryReferenceLevel[] =
				referenceLevelRows
					.filter((row) => STATION_CATALOG_BY_ID.has(row.stationId))
					.map((row) => ({
						id: row.id,
						stationId: row.stationId,
						label: row.label,
						levelMeters: row.levelMeters,
						peakObservedAt: row.peakObservedAt,
						source: row.source,
					}));

			return hydrometrySnapshotResponseSchema.parse({
				generatedAt: windowBounds.nowIso,
				lastSyncAt: syncMetadata.lastSyncAt,
				lastSuccessfulSyncAt: syncMetadata.lastSuccessfulSyncAt,
				stations,
				upstreamTrends,
				referenceLevels,
			});
		},
	};
}

export type HydrometryService = ReturnType<typeof createHydrometryService>;
