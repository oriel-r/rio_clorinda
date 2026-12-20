import { and, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import {
	WEATHER_CITY_CATALOG_BY_ID,
	type WeatherCityId,
	type WeatherSyncStatus,
} from "../../../shared/weather";
import type { Database } from "../../platform/cloudflare/db";
import type { RainGaugeReading } from "./sources/rain-gauges";
import {
	weatherCities,
	type WeatherCityRow,
	weatherSourceState,
	type WeatherSourceStateRow,
	weatherSyncRuns,
	type WeatherSyncRunStatus,
	type WeatherSyncTrigger,
} from "./weather.schema";

type SqliteBatchItem = Parameters<Database["batch"]>[0][number];

export interface WeatherRepositoryOptions {
	db: Database;
	now?: () => Date;
}

export interface WeatherSyncMetadata {
	lastSyncAt: string | null;
	lastSuccessfulSyncAt: string | null;
}

export interface CityOpenMeteoUpdate {
	cityId: WeatherCityId;
	payloadJson: string | null;
	fetchedAt: string;
	syncStatus: WeatherSyncStatus;
	lastError: string | null;
}

export interface CityOfficialAlertsUpdate {
	cityId: WeatherCityId;
	alertsJson: string;
	fetchedAt: string;
}

export interface CityRainGaugeUpdate {
	cityId: WeatherCityId;
	reading: RainGaugeReading | null;
	fetchedAt: string;
}

export interface RecordWeatherSyncRunInput {
	trigger: WeatherSyncTrigger;
	status: WeatherSyncRunStatus;
	succeededCount: number;
	failedCount: number;
	startedAt: string;
	completedAt: string;
	errorSummary: string | null;
}

export function createWeatherRepository(options: WeatherRepositoryOptions) {
	const { db } = options;

	const baseCatalogValues = (cityId: WeatherCityId) => {
		const catalog = WEATHER_CITY_CATALOG_BY_ID.get(cityId);
		if (!catalog) {
			throw new Error(`Unknown weather cityId: ${cityId}`);
		}
		return {
			id: catalog.id,
			name: catalog.name,
			country: catalog.country,
			lng: catalog.coordinates[0],
			lat: catalog.coordinates[1],
		};
	};

	return {
		async getAllCityStates(): Promise<WeatherCityRow[]> {
			return db.select().from(weatherCities);
		},

		async getSyncMetadata(): Promise<WeatherSyncMetadata> {
			const [latestRows, latestSuccessfulRows] = await Promise.all([
				db
					.select({ completedAt: weatherSyncRuns.completedAt })
					.from(weatherSyncRuns)
					.orderBy(
						desc(weatherSyncRuns.completedAt),
						desc(weatherSyncRuns.id),
					)
					.limit(1),
				db
					.select({ completedAt: weatherSyncRuns.completedAt })
					.from(weatherSyncRuns)
					.where(gt(weatherSyncRuns.succeededCount, 0))
					.orderBy(
						desc(weatherSyncRuns.completedAt),
						desc(weatherSyncRuns.id),
					)
					.limit(1),
			]);
			return {
				lastSyncAt: latestRows[0]?.completedAt ?? null,
				lastSuccessfulSyncAt: latestSuccessfulRows[0]?.completedAt ?? null,
			};
		},

		async getAllSourceStates(): Promise<WeatherSourceStateRow[]> {
			return db.select().from(weatherSourceState);
		},

		async claimSourceLease(input: {
			sourceId: string;
			owner: string;
			nowIso: string;
			leaseExpiresAtIso: string;
		}): Promise<WeatherSourceStateRow | null> {
			await db
				.insert(weatherSourceState)
				.values({
					sourceId: input.sourceId,
					consecutiveFailures: 0,
					updatedAt: input.nowIso,
				})
				.onConflictDoNothing();
			const rows = await db
				.update(weatherSourceState)
				.set({
					leaseOwner: input.owner,
					leaseExpiresAt: input.leaseExpiresAtIso,
					updatedAt: input.nowIso,
				})
				.where(
					and(
						eq(weatherSourceState.sourceId, input.sourceId),
						or(
							isNull(weatherSourceState.leaseExpiresAt),
							lte(weatherSourceState.leaseExpiresAt, input.nowIso),
						),
						or(
							isNull(weatherSourceState.nextAttemptAt),
							lte(weatherSourceState.nextAttemptAt, input.nowIso),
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
				.update(weatherSourceState)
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
						eq(weatherSourceState.sourceId, input.sourceId),
						eq(weatherSourceState.leaseOwner, input.owner),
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
				.insert(weatherSourceState)
				.values({
					sourceId: input.sourceId,
					lastAttemptAt: input.nowIso,
					lastSuccessAt: input.succeeded ? input.nowIso : null,
					consecutiveFailures: input.consecutiveFailures,
					nextAttemptAt: input.nextAttemptAtIso,
					updatedAt: input.nowIso,
				})
				.onConflictDoUpdate({
					target: weatherSourceState.sourceId,
					set: {
						lastAttemptAt: input.nowIso,
						...(input.succeeded ? { lastSuccessAt: input.nowIso } : {}),
						consecutiveFailures: input.consecutiveFailures,
						nextAttemptAt: input.nextAttemptAtIso,
						updatedAt: input.nowIso,
					},
				});
		},

		async persistUpdates(input: {
			openMeteoUpdates: readonly CityOpenMeteoUpdate[];
			officialAlertUpdates: readonly CityOfficialAlertsUpdate[];
			rainGaugeUpdates: readonly CityRainGaugeUpdate[];
			syncRun: RecordWeatherSyncRunInput;
		}): Promise<void> {
			const statements: SqliteBatchItem[] = [];

			for (const update of input.openMeteoUpdates) {
				const base = baseCatalogValues(update.cityId);
				if (update.payloadJson !== null) {
					statements.push(
						db
							.insert(weatherCities)
							.values({
								...base,
								openMeteoJson: update.payloadJson,
								openMeteoFetchedAt: update.fetchedAt,
								syncStatus: "ok",
								lastError: null,
								updatedAt: update.fetchedAt,
							})
							.onConflictDoUpdate({
								target: weatherCities.id,
								set: {
									name: base.name,
									country: base.country,
									lng: base.lng,
									lat: base.lat,
									openMeteoJson: update.payloadJson,
									openMeteoFetchedAt: update.fetchedAt,
									syncStatus: "ok",
									lastError: null,
									updatedAt: update.fetchedAt,
								},
							}),
					);
				} else {
					statements.push(
						db
							.insert(weatherCities)
							.values({
								...base,
								syncStatus: "error",
								lastError: update.lastError,
								updatedAt: update.fetchedAt,
							})
							.onConflictDoUpdate({
								target: weatherCities.id,
								set: {
									name: base.name,
									country: base.country,
									lng: base.lng,
									lat: base.lat,
									syncStatus: sql`CASE WHEN ${weatherCities.openMeteoJson} IS NOT NULL THEN 'stale' ELSE 'error' END`,
									lastError: update.lastError,
									updatedAt: update.fetchedAt,
								},
							}),
					);
				}
			}

			for (const update of input.officialAlertUpdates) {
				const base = baseCatalogValues(update.cityId);
				statements.push(
					db
						.insert(weatherCities)
						.values({
							...base,
							officialAlertsJson: update.alertsJson,
							officialAlertsFetchedAt: update.fetchedAt,
							syncStatus: "pending",
							updatedAt: update.fetchedAt,
						})
						.onConflictDoUpdate({
							target: weatherCities.id,
							set: {
								name: base.name,
								country: base.country,
								lng: base.lng,
								lat: base.lat,
								officialAlertsJson: update.alertsJson,
								officialAlertsFetchedAt: update.fetchedAt,
								updatedAt: update.fetchedAt,
							},
						}),
				);
			}

			for (const update of input.rainGaugeUpdates) {
				const base = baseCatalogValues(update.cityId);
				statements.push(
					db
						.insert(weatherCities)
						.values({
							...base,
							gaugeRain24hMm: update.reading?.mm ?? null,
							gaugeRainSource: update.reading?.source ?? null,
							gaugeRainStationName: update.reading?.stationName ?? null,
							gaugeRainObservedAt: update.reading?.observedAt ?? null,
							gaugeFetchedAt: update.fetchedAt,
							syncStatus: "pending",
							updatedAt: update.fetchedAt,
						})
						.onConflictDoUpdate({
							target: weatherCities.id,
							set: {
								name: base.name,
								country: base.country,
								lng: base.lng,
								lat: base.lat,
								gaugeRain24hMm: update.reading?.mm ?? null,
								gaugeRainSource: update.reading?.source ?? null,
								gaugeRainStationName: update.reading?.stationName ?? null,
								gaugeRainObservedAt: update.reading?.observedAt ?? null,
								gaugeFetchedAt: update.fetchedAt,
								updatedAt: update.fetchedAt,
							},
						}),
				);
			}

			statements.push(db.insert(weatherSyncRuns).values(input.syncRun));

			const [first, ...rest] = statements;
			if (first) {
				await db.batch([first, ...rest]);
			}
		},
	};
}

export type WeatherRepository = ReturnType<typeof createWeatherRepository>;
