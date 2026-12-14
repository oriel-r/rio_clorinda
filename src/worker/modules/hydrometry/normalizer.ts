import {
	computeTrendDirection,
	getUpstreamStationForRiver,
	hydrometryReadingSchema,
	hydrometryStationSnapshotSchema,
	hydrometryUpstreamTrendSchema,
	RIVER_IDS,
	STATION_CATALOG,
	UPSTREAM_TREND_RANGE_DAYS,
	type FloodStatus,
	type HydrometryReading,
	type HydrometryStationSnapshot,
	type HydrometryTrendPoint,
	type HydrometryUpstreamTrend,
	type RawUnit,
	type ReadonlyStationCatalogEntry,
	type TrendDirection,
} from "../../../shared/hydrometry";
import { createLogger } from "../../platform/cloudflare/logger";
import {
	fetchDmhIndexSummary,
	fetchDmhStationSeries,
	type DmhIndexSummaryEntry,
} from "./sources/dmh";
import { fetchInaSeries } from "./sources/ina";
import {
	fetchPnaPortReading,
	PNA_PILCOMAYO_PORT_ID,
	PNA_PILCOMAYO_PORT_NAME,
} from "./sources/pna";
import type {
	RawAgencyPayload,
	RawObservationSample,
	SourceClientOptions,
} from "./sources/types";

export const FLOOD_RISE_ALERT_BUFFER_METERS = 0.5;
export const FLOOD_RISE_MIN_DELTA_METERS = 0.75;
const MS_PER_DAY = 86_400_000;
const PNA_FALLBACK_STATION_ID = "ina-puerto-pilcomayo-pna";

function normalizeZero(value: number): number {
	return Object.is(value, -0) ? 0 : value;
}

export function roundMeters(value: number): number {
	if (!Number.isFinite(value)) {
		throw new RangeError(`Expected finite meter value, got ${value}`);
	}
	const rounded = Math.round(value * 1000) / 1000;
	return normalizeZero(rounded);
}

export function convertToMeters(value: number, unit: RawUnit): number {
	if (!Number.isFinite(value)) {
		throw new RangeError(`Expected finite raw value, got ${value}`);
	}
	return unit === "cm" ? roundMeters(value / 100) : roundMeters(value);
}

export function computeFloodStatus(
	levelMeters: number,
	thresholds: {
		lowWaterLevelMeters: number | null;
		alertLevelMeters: number | null;
		evacuationLevelMeters: number | null;
	},
): FloodStatus {
	if (
		thresholds.evacuationLevelMeters !== null &&
		levelMeters >= thresholds.evacuationLevelMeters
	) {
		return "evacuation";
	}
	if (
		thresholds.alertLevelMeters !== null &&
		levelMeters >= thresholds.alertLevelMeters
	) {
		return "alert";
	}
	if (
		thresholds.lowWaterLevelMeters !== null &&
		levelMeters <= thresholds.lowWaterLevelMeters
	) {
		return "low";
	}
	if (
		thresholds.alertLevelMeters !== null ||
		thresholds.evacuationLevelMeters !== null ||
		thresholds.lowWaterLevelMeters !== null
	) {
		return "normal";
	}
	return "unknown";
}

export function computeAlertMarginMeters(
	levelMeters: number,
	alertLevelMeters: number | null,
): number | null {
	if (alertLevelMeters === null) {
		return null;
	}
	return roundMeters(levelMeters - alertLevelMeters);
}

export function isFloodRiseApproaching(params: {
	latestLevelMeters: number | null;
	deltaMeters: number | null;
	trendDirection: TrendDirection | null;
	alertLevelMeters: number | null;
}): boolean {
	const { latestLevelMeters, deltaMeters, trendDirection, alertLevelMeters } =
		params;
	if (
		latestLevelMeters === null ||
		deltaMeters === null ||
		trendDirection === null
	) {
		return false;
	}

	if (alertLevelMeters !== null) {
		if (latestLevelMeters >= alertLevelMeters && trendDirection !== "falling") {
			return true;
		}
		if (
			trendDirection === "rising" &&
			(latestLevelMeters >=
				roundMeters(alertLevelMeters - FLOOD_RISE_ALERT_BUFFER_METERS) ||
				deltaMeters >= FLOOD_RISE_MIN_DELTA_METERS)
		) {
			return true;
		}
		return false;
	}

	return (
		trendDirection === "rising" && deltaMeters >= FLOOD_RISE_MIN_DELTA_METERS
	);
}

function isSampleInFuture(sample: RawObservationSample, nowDate: Date): boolean {
	const observedAtMs = Date.parse(sample.observedAt);
	if (!Number.isFinite(observedAtMs)) {
		return true;
	}
	const nowMs = nowDate.getTime();
	if (!Number.isFinite(nowMs)) {
		return false;
	}
	const maxAllowedMs =
		sample.timePrecision === "day"
			? Date.UTC(
					nowDate.getUTCFullYear(),
					nowDate.getUTCMonth(),
					nowDate.getUTCDate(),
					23,
					59,
					59,
					999,
				)
			: nowMs;
	return observedAtMs > maxAllowedMs;
}

export function normalizeStationReading(
	entry: ReadonlyStationCatalogEntry,
	raw: RawAgencyPayload,
	fetchedAt: string,
): HydrometryReading | null {
	if (raw.latest === null) {
		return null;
	}

	const fetchedAtDate = new Date(fetchedAt);
	let selectedSample: RawObservationSample | null = raw.latest;
	let selectedDailyDelta = raw.dailyDeltaRaw;

	if (
		entry.role === "upstream" &&
		Number.isFinite(fetchedAtDate.getTime()) &&
		isSampleInFuture(raw.latest, fetchedAtDate)
	) {
		selectedSample = null;
		selectedDailyDelta = null;
		for (let i = raw.series.length - 1; i >= 0; i -= 1) {
			if (!isSampleInFuture(raw.series[i], fetchedAtDate)) {
				selectedSample = raw.series[i];
				break;
			}
		}
		if (selectedSample === null) {
			return null;
		}
	}

	const levelMeters = convertToMeters(
		selectedSample.rawValue,
		selectedSample.rawUnit,
	);
	const dailyDeltaMeters =
		selectedDailyDelta !== null
			? convertToMeters(selectedDailyDelta.value, selectedDailyDelta.unit)
			: null;

	const thresholds = {
		lowWaterLevelMeters: entry.lowWaterLevelMeters,
		alertLevelMeters: entry.alertLevelMeters,
		evacuationLevelMeters: entry.evacuationLevelMeters,
	};

	return hydrometryReadingSchema.parse({
		levelMeters,
		rawValue: normalizeZero(selectedSample.rawValue),
		rawUnit: selectedSample.rawUnit,
		dailyDeltaMeters,
		floodStatus: computeFloodStatus(levelMeters, thresholds),
		alertMarginMeters: computeAlertMarginMeters(
			levelMeters,
			entry.alertLevelMeters,
		),
		alertLevelMeters: entry.alertLevelMeters,
		evacuationLevelMeters: entry.evacuationLevelMeters,
		lowWaterLevelMeters: entry.lowWaterLevelMeters,
		observedAt: selectedSample.observedAt,
		fetchedAt,
		timePrecision: selectedSample.timePrecision,
	});
}

function filterSeriesToSevenDayWindow(
	series: readonly RawObservationSample[],
	now: Date,
): RawObservationSample[] {
	const nowMs = now.getTime();
	const instantStartMs = nowMs - UPSTREAM_TREND_RANGE_DAYS * MS_PER_DAY;
	const dayStartDate = new Date(instantStartMs);
	const dayStartMs = Date.UTC(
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

	const deduped = new Map<string, RawObservationSample>();
	for (const sample of series) {
		const observedAtMs = Date.parse(sample.observedAt);
		if (!Number.isFinite(observedAtMs)) {
			continue;
		}
		const inWindow =
			sample.timePrecision === "day"
				? observedAtMs >= dayStartMs && observedAtMs <= dayEndMs
				: observedAtMs >= instantStartMs && observedAtMs <= nowMs;
		if (!inWindow) {
			continue;
		}
		deduped.set(new Date(observedAtMs).toISOString(), sample);
	}

	return Array.from(deduped.values()).sort(
		(a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt),
	);
}

export function normalizeTrendPoints(
	series: readonly RawObservationSample[],
	now: Date,
): HydrometryTrendPoint[] {
	return filterSeriesToSevenDayWindow(series, now).map((sample) => ({
		observedAt: new Date(Date.parse(sample.observedAt)).toISOString(),
		levelMeters: convertToMeters(sample.rawValue, sample.rawUnit),
	}));
}

export function normalizeUpstreamTrend(
	entry: ReadonlyStationCatalogEntry,
	raw: RawAgencyPayload | null,
	now: Date,
): HydrometryUpstreamTrend {
	const points = raw ? normalizeTrendPoints(raw.series, now) : [];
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

	return hydrometryUpstreamTrendSchema.parse({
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
	});
}

export interface StationIngestionResult {
	station: ReadonlyStationCatalogEntry;
	reading: HydrometryReading | null;
	trendPoints: HydrometryTrendPoint[];
	syncStatus: "ok" | "error";
	error: string | null;
	usedFallback: boolean;
}

export interface HydrometryIngestionBatch {
	fetchedAt: string;
	stationResults: StationIngestionResult[];
	upstreamTrends: HydrometryUpstreamTrend[];
	succeededCount: number;
	failedCount: number;
}

export function toHydrometryStationSnapshot(
	result: StationIngestionResult,
): HydrometryStationSnapshot {
	const { station, reading, syncStatus, error } = result;
	return hydrometryStationSnapshotSchema.parse({
		id: station.id,
		name: station.name,
		river: station.river,
		country: station.country,
		agency: station.agency,
		role: station.role,
		coordinates: [station.coordinates[0], station.coordinates[1]],
		scaleSystem: station.scaleSystem,
		isProxied: station.isProxied,
		proxySourceStationId: station.proxySourceStationId,
		proxyNote: station.proxyNote,
		reading,
		syncStatus,
		lastError: error,
	});
}

function formatErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export async function ingestHydrometrySources(
	options: SourceClientOptions = {},
): Promise<HydrometryIngestionBatch> {
	const nowFn = options.now ?? (() => new Date());
	const nowDate = nowFn();
	const fetchedAt = nowDate.toISOString();
	const logger =
		options.logger ?? createLogger(["hydrometry", "ingestion"]);

	const nonProxiedInaEntries = STATION_CATALOG.filter(
		(entry) => !entry.isProxied && entry.agency === "ina_alerta5",
	);
	const nonProxiedDmhEntries = STATION_CATALOG.filter(
		(entry) => !entry.isProxied && entry.agency === "dmh_py",
	);
	const proxiedEntries = STATION_CATALOG.filter((entry) => entry.isProxied);

	const uniqueInaSeriesIds = Array.from(
		new Set(nonProxiedInaEntries.map((entry) => entry.externalRef)),
	);
	const uniqueDmhCodes = Array.from(
		new Set(nonProxiedDmhEntries.map((entry) => entry.externalRef)),
	);

	const inaPayloadBySeriesId = new Map<string, RawAgencyPayload>();
	const inaErrorBySeriesId = new Map<string, string>();
	const dmhPayloadByCode = new Map<string, RawAgencyPayload>();
	const dmhErrorByCode = new Map<string, string>();

	const runInaPipeline = async (): Promise<void> => {
		const settled = await Promise.allSettled(
			uniqueInaSeriesIds.map(async (seriesId) => {
				const payload = await fetchInaSeries(seriesId, options);
				return { seriesId, payload };
			}),
		);
		settled.forEach((outcome, idx) => {
			const seriesId = uniqueInaSeriesIds[idx];
			if (outcome.status === "fulfilled") {
				inaPayloadBySeriesId.set(seriesId, outcome.value.payload);
			} else {
				const message = formatErrorMessage(outcome.reason);
				inaErrorBySeriesId.set(seriesId, message);
				logger.warn("INA series fetch failed", { seriesId, error: message });
			}
		});
	};

	const runDmhPipeline = async (): Promise<void> => {
		if (uniqueDmhCodes.length === 0) {
			return;
		}
		let dmhIndexSummary: ReadonlyMap<string, DmhIndexSummaryEntry> | undefined;
		try {
			dmhIndexSummary = await fetchDmhIndexSummary(options);
		} catch (error) {
			logger.warn(
				"DMH indexconvencional.php fetch failed; falling back to vermas series deltas",
				{
					error: formatErrorMessage(error),
				},
			);
		}

		const settled = await Promise.allSettled(
			uniqueDmhCodes.map(async (code) => {
				const payload = await fetchDmhStationSeries(code, {
					...options,
					indexSummary: dmhIndexSummary,
				});
				return { code, payload };
			}),
		);
		settled.forEach((outcome, idx) => {
			const code = uniqueDmhCodes[idx];
			if (outcome.status === "fulfilled") {
				dmhPayloadByCode.set(code, outcome.value.payload);
			} else {
				const message = formatErrorMessage(outcome.reason);
				dmhErrorByCode.set(code, message);
				logger.warn("DMH station fetch failed", { code, error: message });
			}
		});
	};

	await Promise.all([runInaPipeline(), runDmhPipeline()]);

	const rawByStationId = new Map<string, RawAgencyPayload>();
	const resultByStationId = new Map<string, StationIngestionResult>();

	for (const entry of nonProxiedInaEntries) {
		let raw = inaPayloadBySeriesId.get(entry.externalRef) ?? null;
		let fetchError = inaErrorBySeriesId.get(entry.externalRef) ?? null;
		let usedFallback = false;

		if (
			entry.id === PNA_FALLBACK_STATION_ID &&
			(raw === null || raw.latest === null)
		) {
			usedFallback = true;
			const primaryFailureReason =
				fetchError ?? `INA series ${entry.externalRef} returned no observations`;
			try {
				const pnaPayload = await fetchPnaPortReading(PNA_PILCOMAYO_PORT_NAME, {
					...options,
					portId: PNA_PILCOMAYO_PORT_ID,
				});
				if (pnaPayload.latest !== null) {
					raw = pnaPayload;
					fetchError = null;
				} else {
					raw = pnaPayload;
					fetchError = `${primaryFailureReason}; PNA fallback ${PNA_PILCOMAYO_PORT_NAME} (${PNA_PILCOMAYO_PORT_ID}) reported unavailable reading`;
				}
			} catch (fallbackError) {
				fetchError = `${primaryFailureReason}; PNA fallback failed: ${formatErrorMessage(fallbackError)}`;
			}
		}

		if (fetchError !== null) {
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: raw ? normalizeTrendPoints(raw.series, nowDate) : [],
				syncStatus: "error",
				error: fetchError,
				usedFallback,
			});
			continue;
		}

		if (!raw || raw.latest === null) {
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: raw ? normalizeTrendPoints(raw.series, nowDate) : [],
				syncStatus: "error",
				error: `No valid observations returned for INA series ${entry.externalRef}`,
				usedFallback,
			});
			continue;
		}

		try {
			const reading = normalizeStationReading(entry, raw, fetchedAt);
			const trendPoints = normalizeTrendPoints(raw.series, nowDate);
			rawByStationId.set(entry.id, raw);
			resultByStationId.set(entry.id, {
				station: entry,
				reading,
				trendPoints,
				syncStatus: reading ? "ok" : "error",
				error: reading ? null : "Failed to normalize INA reading",
				usedFallback,
			});
		} catch (error) {
			const message = formatErrorMessage(error);
			logger.error("INA normalization failed", {
				stationId: entry.id,
				error: message,
			});
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: [],
				syncStatus: "error",
				error: message,
				usedFallback,
			});
		}
	}

	for (const entry of nonProxiedDmhEntries) {
		const raw = dmhPayloadByCode.get(entry.externalRef) ?? null;
		const fetchError = dmhErrorByCode.get(entry.externalRef) ?? null;

		if (fetchError !== null) {
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: [],
				syncStatus: "error",
				error: fetchError,
				usedFallback: false,
			});
			continue;
		}

		if (!raw || raw.latest === null) {
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: raw ? normalizeTrendPoints(raw.series, nowDate) : [],
				syncStatus: "error",
				error: `No valid observations returned for DMH station ${entry.externalRef}`,
				usedFallback: false,
			});
			continue;
		}

		try {
			const reading = normalizeStationReading(entry, raw, fetchedAt);
			const trendPoints = normalizeTrendPoints(raw.series, nowDate);
			rawByStationId.set(entry.id, raw);
			resultByStationId.set(entry.id, {
				station: entry,
				reading,
				trendPoints,
				syncStatus: reading ? "ok" : "error",
				error: reading ? null : "Failed to normalize DMH reading",
				usedFallback: false,
			});
		} catch (error) {
			const message = formatErrorMessage(error);
			logger.error("DMH normalization failed", {
				stationId: entry.id,
				error: message,
			});
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: [],
				syncStatus: "error",
				error: message,
				usedFallback: false,
			});
		}
	}

	for (const entry of proxiedEntries) {
		const sourceId = entry.proxySourceStationId;
		const sourceResult = sourceId ? resultByStationId.get(sourceId) : undefined;
		const sourceRaw = sourceId ? rawByStationId.get(sourceId) : undefined;

		if (
			!sourceResult ||
			sourceResult.syncStatus !== "ok" ||
			!sourceRaw ||
			sourceRaw.latest === null
		) {
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: [],
				syncStatus: "error",
				error:
					sourceResult?.error ??
					`Proxy source station ${sourceId ?? "unknown"} unavailable`,
				usedFallback: false,
			});
			continue;
		}

		try {
			const reading = normalizeStationReading(entry, sourceRaw, fetchedAt);
			resultByStationId.set(entry.id, {
				station: entry,
				reading,
				trendPoints: sourceResult.trendPoints,
				syncStatus: reading ? "ok" : "error",
				error: reading ? null : "Failed to normalize proxied reading",
				usedFallback: sourceResult.usedFallback,
			});
		} catch (error) {
			const message = formatErrorMessage(error);
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: [],
				syncStatus: "error",
				error: message,
				usedFallback: false,
			});
		}
	}

	const stationResults: StationIngestionResult[] = STATION_CATALOG.map(
		(entry) => {
			const existing = resultByStationId.get(entry.id);
			if (existing) {
				return existing;
			}
			return {
				station: entry,
				reading: null,
				trendPoints: [],
				syncStatus: "error",
				error: `No ingestion handler configured for agency ${entry.agency}`,
				usedFallback: false,
			};
		},
	);

	const upstreamTrends: HydrometryUpstreamTrend[] = [];
	for (const river of RIVER_IDS) {
		const upstreamEntry = getUpstreamStationForRiver(river);
		if (!upstreamEntry) {
			continue;
		}
		const raw = rawByStationId.get(upstreamEntry.id) ?? null;
		upstreamTrends.push(normalizeUpstreamTrend(upstreamEntry, raw, nowDate));
	}

	let succeededCount = 0;
	let failedCount = 0;
	for (const result of stationResults) {
		if (result.syncStatus === "ok") {
			succeededCount += 1;
		} else {
			failedCount += 1;
		}
	}

	return {
		fetchedAt,
		stationResults,
		upstreamTrends,
		succeededCount,
		failedCount,
	};
}
