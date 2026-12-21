import {
	and,
	asc,
	desc,
	eq,
	gt,
	inArray,
	isNull,
	lt,
	lte,
	notInArray,
	or,
	sql,
} from "drizzle-orm";
import type {
	HydrometryReading,
	StationSyncStatus,
	TimePrecision,
} from "../../../shared/hydrometry";
import { STATION_CATALOG_BY_ID } from "../../../shared/hydrometry";
import type { Database } from "../../platform/cloudflare/db";
import {
	type HydrometryReferenceLevelRow,
	hydrometryReferenceLevels,
	type HydrometryStationRow,
	hydrometryStations,
	type HydrometrySyncRunStatus,
	hydrometrySyncRuns,
	type HydrometrySourceStateRow,
	hydrometrySourceState,
	type HydrometrySyncTrigger,
	type HydrometryTrendPointRow,
	hydrometryTrendPoints,
} from "./hydrometry.schema";

const TREND_UPSERT_CHUNK_SIZE = 15;

type SqliteBatchItem = Parameters<Database["batch"]>[0][number];

export interface HydrometryRepositoryOptions {
	db: Database;
	now?: () => Date;
}

export interface UpsertStationStateInput {
	stationId: string;
	syncStatus: StationSyncStatus;
	lastError: string | null;
	reading: HydrometryReading | null;
	updatedAt: string;
}

export interface UpsertTrendPointInput {
	stationId: string;
	observedAt: string;
	levelMeters: number;
	timePrecision: TimePrecision;
	updatedAt: string;
}

export interface TrendPruneCutoffs {
	instantCutoffIso: string;
	dayCutoffIso: string;
	allowedUpstreamStationIds: readonly string[];
	pruneStationIds?: readonly string[];
}

export interface RecordSyncRunInput {
	trigger: HydrometrySyncTrigger;
	status: HydrometrySyncRunStatus;
	succeededCount: number;
	failedCount: number;
	startedAt: string;
	completedAt: string;
	errorSummary: string | null;
}

export interface PersistSyncBatchInput {
	stationUpdates: readonly UpsertStationStateInput[];
	trendPoints: readonly UpsertTrendPointInput[];
	pruneCutoffs: TrendPruneCutoffs;
	syncRun: RecordSyncRunInput;
}

export interface HydrometrySyncMetadata {
	lastSyncAt: string | null;
	lastSuccessfulSyncAt: string | null;
}

export function createHydrometryRepository(
	options: HydrometryRepositoryOptions,
) {
	const { db } = options;

	return {
		async getAllStationStates(): Promise<HydrometryStationRow[]> {
			return db.select().from(hydrometryStations);
		},

		async getReferenceLevels(): Promise<HydrometryReferenceLevelRow[]> {
			return db
				.select()
				.from(hydrometryReferenceLevels)
				.orderBy(
					sql`CASE WHEN ${hydrometryReferenceLevels.peakObservedAt} IS NULL THEN 1 ELSE 0 END ASC`,
					asc(hydrometryReferenceLevels.peakObservedAt),
					asc(hydrometryReferenceLevels.levelMeters),
					asc(hydrometryReferenceLevels.id),
				);
		},

		async getSyncMetadata(): Promise<HydrometrySyncMetadata> {
			const [latestRows, latestSuccessfulRows] = await Promise.all([
				db
					.select({ completedAt: hydrometrySyncRuns.completedAt })
					.from(hydrometrySyncRuns)
					.orderBy(
						desc(hydrometrySyncRuns.completedAt),
						desc(hydrometrySyncRuns.id),
					)
					.limit(1),
				db
					.select({ completedAt: hydrometrySyncRuns.completedAt })
					.from(hydrometrySyncRuns)
					.where(gt(hydrometrySyncRuns.succeededCount, 0))
					.orderBy(
						desc(hydrometrySyncRuns.completedAt),
						desc(hydrometrySyncRuns.id),
					)
					.limit(1),
			]);

			return {
				lastSyncAt: latestRows[0]?.completedAt ?? null,
				lastSuccessfulSyncAt: latestSuccessfulRows[0]?.completedAt ?? null,
			};
		},

		async getTrendPointsForStations(
			stationIds: readonly string[],
		): Promise<HydrometryTrendPointRow[]> {
			if (stationIds.length === 0) {
				return [];
			}
			return db
				.select()
				.from(hydrometryTrendPoints)
				.where(inArray(hydrometryTrendPoints.stationId, [...stationIds]))
				.orderBy(asc(hydrometryTrendPoints.observedAt));
		},

		async getAllSourceStates(): Promise<HydrometrySourceStateRow[]> {
			return db.select().from(hydrometrySourceState);
		},

		async claimSourceLease(input: {
			sourceId: string;
			owner: string;
			nowIso: string;
			leaseExpiresAtIso: string;
		}): Promise<HydrometrySourceStateRow | null> {
			await db
				.insert(hydrometrySourceState)
				.values({
					sourceId: input.sourceId,
					consecutiveFailures: 0,
					updatedAt: input.nowIso,
				})
				.onConflictDoNothing();
			const rows = await db
				.update(hydrometrySourceState)
				.set({
					leaseOwner: input.owner,
					leaseExpiresAt: input.leaseExpiresAtIso,
					updatedAt: input.nowIso,
				})
				.where(
					and(
						eq(hydrometrySourceState.sourceId, input.sourceId),
						or(
							isNull(hydrometrySourceState.leaseExpiresAt),
							lte(hydrometrySourceState.leaseExpiresAt, input.nowIso),
						),
						or(
							isNull(hydrometrySourceState.nextAttemptAt),
							lte(hydrometrySourceState.nextAttemptAt, input.nowIso),
						),
					),
				)
				.returning();
			return rows[0] ?? null;
		},

		async releaseSourceLease(input: {
			sourceId: string;
			owner: string;
			nowIso: string;
			succeeded: boolean;
			consecutiveFailures: number;
			nextAttemptAtIso: string;
		}): Promise<void> {
			await db
				.update(hydrometrySourceState)
				.set({
					leaseOwner: null,
					leaseExpiresAt: null,
					lastAttemptAt: input.nowIso,
					...(input.succeeded ? { lastSuccessAt: input.nowIso } : {}),
					consecutiveFailures: input.consecutiveFailures,
					nextAttemptAt: input.nextAttemptAtIso,
					updatedAt: input.nowIso,
				})
				.where(
					and(
						eq(hydrometrySourceState.sourceId, input.sourceId),
						eq(hydrometrySourceState.leaseOwner, input.owner),
					),
				);
		},

		async recordSourceState(input: {
			sourceId: string;
			nowIso: string;
			succeeded: boolean;
			consecutiveFailures: number;
			nextAttemptAtIso: string;
		}): Promise<void> {
			await db
				.insert(hydrometrySourceState)
				.values({
					sourceId: input.sourceId,
					lastAttemptAt: input.nowIso,
					lastSuccessAt: input.succeeded ? input.nowIso : null,
					consecutiveFailures: input.consecutiveFailures,
					nextAttemptAt: input.nextAttemptAtIso,
					updatedAt: input.nowIso,
				})
				.onConflictDoUpdate({
					target: hydrometrySourceState.sourceId,
					set: {
						lastAttemptAt: input.nowIso,
						...(input.succeeded ? { lastSuccessAt: input.nowIso } : {}),
						consecutiveFailures: input.consecutiveFailures,
						nextAttemptAt: input.nextAttemptAtIso,
						updatedAt: input.nowIso,
					},
				});
		},

		async persistSyncBatch(input: PersistSyncBatchInput): Promise<void> {
			const statements: SqliteBatchItem[] = [];

			for (const update of input.stationUpdates) {
				const catalog = STATION_CATALOG_BY_ID.get(update.stationId);
				if (!catalog) {
					throw new Error(
						`Unknown stationId in persistSyncBatch: ${update.stationId}`,
					);
				}

				const baseCatalogColumns = {
					id: catalog.id,
					name: catalog.name,
					river: catalog.river,
					country: catalog.country,
					agency: catalog.agency,
					role: catalog.role,
					lng: catalog.coordinates[0],
					lat: catalog.coordinates[1],
					scaleSystem: catalog.scaleSystem,
					externalRef: catalog.externalRef,
					isProxied: catalog.isProxied,
					proxySourceStationId: catalog.proxySourceStationId,
					proxyNote: catalog.proxyNote,
				};

				if (update.reading !== null) {
					const readingColumns = {
						levelMeters: update.reading.levelMeters,
						rawValue: update.reading.rawValue,
						rawUnit: update.reading.rawUnit,
						dailyDeltaMeters: update.reading.dailyDeltaMeters,
						deltaPeriodHours: update.reading.deltaPeriodHours ?? null,
						qualityWarning: update.reading.qualityWarning ?? null,
						floodStatus: update.reading.floodStatus,
						alertMarginMeters: update.reading.alertMarginMeters,
						alertLevelMeters: update.reading.alertLevelMeters,
						evacuationLevelMeters: update.reading.evacuationLevelMeters,
						lowWaterLevelMeters: update.reading.lowWaterLevelMeters,
						observedAt: update.reading.observedAt,
						fetchedAt: update.reading.fetchedAt,
						timePrecision: update.reading.timePrecision,
					};

					statements.push(
						db
							.insert(hydrometryStations)
							.values({
								...baseCatalogColumns,
								...readingColumns,
								syncStatus: "ok",
								lastError: null,
								updatedAt: update.updatedAt,
							})
							.onConflictDoUpdate({
								target: hydrometryStations.id,
								set: {
									name: catalog.name,
									river: catalog.river,
									country: catalog.country,
									agency: catalog.agency,
									role: catalog.role,
									lng: catalog.coordinates[0],
									lat: catalog.coordinates[1],
									scaleSystem: catalog.scaleSystem,
									externalRef: catalog.externalRef,
									isProxied: catalog.isProxied,
									proxySourceStationId: catalog.proxySourceStationId,
									proxyNote: catalog.proxyNote,
									...readingColumns,
									syncStatus: "ok",
									lastError: null,
									updatedAt: update.updatedAt,
								},
							}),
					);
				} else {
					const preserveCachedReadingAsFresh = update.syncStatus === "ok";
					statements.push(
						db
							.insert(hydrometryStations)
							.values({
								...baseCatalogColumns,
								levelMeters: null,
								rawValue: null,
								rawUnit: null,
								dailyDeltaMeters: null,
								deltaPeriodHours: null,
								qualityWarning: null,
								floodStatus: null,
								alertMarginMeters: null,
								alertLevelMeters: null,
								evacuationLevelMeters: null,
								lowWaterLevelMeters: null,
								observedAt: null,
								fetchedAt: null,
								timePrecision: null,
								syncStatus: "error",
								lastError: update.lastError,
								updatedAt: update.updatedAt,
							})
							.onConflictDoUpdate({
								target: hydrometryStations.id,
								set: {
									name: catalog.name,
									river: catalog.river,
									country: catalog.country,
									agency: catalog.agency,
									role: catalog.role,
									lng: catalog.coordinates[0],
									lat: catalog.coordinates[1],
									scaleSystem: catalog.scaleSystem,
									externalRef: catalog.externalRef,
									isProxied: catalog.isProxied,
									proxySourceStationId: catalog.proxySourceStationId,
									proxyNote: catalog.proxyNote,
									// Preserve cached reading columns on failure; promote to stale when observed_at is already cached.
									...(preserveCachedReadingAsFresh
										? { syncStatus: "ok" as const, lastError: null }
										: {
												syncStatus: sql`CASE WHEN ${hydrometryStations.observedAt} IS NOT NULL THEN 'stale' ELSE 'error' END`,
												lastError: update.lastError,
											}),
									updatedAt: update.updatedAt,
								},
							}),
					);
				}
			}

			if (input.trendPoints.length > 0) {
				const dedupedPoints = new Map<string, UpsertTrendPointInput>();
				for (const point of input.trendPoints) {
					dedupedPoints.set(`${point.stationId}\0${point.observedAt}`, point);
				}

				const uniquePoints = Array.from(dedupedPoints.values());
				for (
					let offset = 0;
					offset < uniquePoints.length;
					offset += TREND_UPSERT_CHUNK_SIZE
				) {
					const chunk = uniquePoints.slice(
						offset,
						offset + TREND_UPSERT_CHUNK_SIZE,
					);
					statements.push(
						db
							.insert(hydrometryTrendPoints)
							.values(chunk)
							.onConflictDoUpdate({
								target: [
									hydrometryTrendPoints.stationId,
									hydrometryTrendPoints.observedAt,
								],
								set: {
									levelMeters: sql`excluded.level_meters`,
									timePrecision: sql`excluded.time_precision`,
									updatedAt: sql`excluded.updated_at`,
								},
							}),
					);
				}
			}

			const pruneStationIds = [...(input.pruneCutoffs.pruneStationIds ?? [])];
			if (pruneStationIds.length > 0) {
				statements.push(
					db
						.delete(hydrometryTrendPoints)
						.where(
							and(
								inArray(hydrometryTrendPoints.stationId, pruneStationIds),
								sql`${hydrometryTrendPoints.timePrecision} = 'instant'`,
								lt(
									hydrometryTrendPoints.observedAt,
									input.pruneCutoffs.instantCutoffIso,
								),
							),
						),
				);

				statements.push(
					db
						.delete(hydrometryTrendPoints)
						.where(
							and(
								inArray(hydrometryTrendPoints.stationId, pruneStationIds),
								sql`${hydrometryTrendPoints.timePrecision} = 'day'`,
								lt(
									hydrometryTrendPoints.observedAt,
									input.pruneCutoffs.dayCutoffIso,
								),
							),
						),
				);
			}

			if (input.pruneCutoffs.allowedUpstreamStationIds.length > 0) {
				statements.push(
					db
						.delete(hydrometryTrendPoints)
						.where(
							notInArray(hydrometryTrendPoints.stationId, [
								...input.pruneCutoffs.allowedUpstreamStationIds,
							]),
						),
				);
			}

			statements.push(db.insert(hydrometrySyncRuns).values(input.syncRun));

			const [firstStatement, ...restStatements] = statements;
			if (firstStatement) {
				await db.batch([firstStatement, ...restStatements]);
			}
		},
	};
}

export type HydrometryRepository = ReturnType<typeof createHydrometryRepository>;
