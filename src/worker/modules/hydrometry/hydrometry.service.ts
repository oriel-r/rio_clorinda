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
	HydrometryStationRow,
	HydrometrySyncRunStatus,
	HydrometrySyncTrigger,
	HydrometryTrendPointRow,
} from "./hydrometry.schema";
import {
	ingestHydrometrySources,
	isFloodRiseApproaching,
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

export function createHydrometryService(options: HydrometryServiceOptions) {
	const { repository } = options;
	const nowFn = options.now ?? (() => new Date());
	const logger = options.logger ?? createLogger(["hydrometry", "service"]);

	return {
		async syncLatestData(
			trigger: HydrometrySyncTrigger,
		): Promise<HydrometrySyncResult> {
			const startedAtDate = nowFn();
			const startedAt = startedAtDate.toISOString();

			const batch = await ingestHydrometrySources({
				fetchFn: options.fetchFn,
				now: () => startedAtDate,
				timeoutMs: options.timeoutMs,
				logger,
			});

			const upstreamStations = getUpstreamStations();
			const upstreamStationIds = new Set(
				upstreamStations.map((station) => station.id),
			);

			const stationUpdates: UpsertStationStateInput[] = batch.stationResults.map(
				(result) => ({
					stationId: result.station.id,
					syncStatus:
						result.syncStatus === "ok" && result.reading !== null
							? "ok"
							: "error",
					lastError:
						result.syncStatus === "ok" && result.reading !== null
							? null
							: (result.error ?? "Upstream fetch failed"),
					reading: result.syncStatus === "ok" ? result.reading : null,
					updatedAt: batch.fetchedAt,
				}),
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

			const completedAt = nowFn().toISOString();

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
