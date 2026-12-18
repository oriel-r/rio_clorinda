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
	type HydrometryQualityWarning,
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
	createDmhPayloadFromIndexEntry,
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
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
export const PNA_MAX_OBSERVATION_AGE_MS = 12 * MS_PER_HOUR;
export const INA_MAX_OBSERVATION_AGE_MS = 18 * MS_PER_HOUR;
export const DMH_MAX_OBSERVATION_AGE_MS = 36 * MS_PER_HOUR;
export const SUSPICIOUS_JUMP_LOOKBACK_HOURS = 24;
export const SUSPICIOUS_JUMP_MAX_DELTA_METERS = 3;
export const SUSPICIOUS_JUMP_MAX_RATE_METERS_PER_HOUR = 0.5;
const MIN_RATE_COMPARISON_WINDOW_HOURS = 1;
const PNA_STATION_ID = "ina-puerto-pilcomayo-pna";
const PNA_FALLBACK_SERIES_ID = "55";
const PNA_FALLBACK_WINDOW_DAYS = 2;
const DMH_CONCEPCION_STATION_ID = "dmh-concepcion";

export interface HydrometryIngestionTargets {
	pna?: boolean;
	ina?: boolean;
	inaWindowDays?: number;
	dmhIndex?: boolean;
	dmhConcepcion?: boolean;
}

export interface HydrometryIngestionOptions extends SourceClientOptions {
	targets?: HydrometryIngestionTargets;
}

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

export function detectReadingQualityWarning(
	levelMeters: number,
	selectedSample: RawObservationSample,
	series: readonly RawObservationSample[],
): HydrometryQualityWarning | null {
	const currentMs = Date.parse(selectedSample.observedAt);
	if (!Number.isFinite(currentMs)) {
		return null;
	}
	const windowStartMs = currentMs - SUSPICIOUS_JUMP_LOOKBACK_HOURS * MS_PER_HOUR;
	for (const sample of series) {
		const sampleMs = Date.parse(sample.observedAt);
		if (
			!Number.isFinite(sampleMs) ||
			sampleMs >= currentMs ||
			sampleMs < windowStartMs
		) {
			continue;
		}
		const sampleLevelMeters = convertToMeters(sample.rawValue, sample.rawUnit);
		const deltaMeters = Math.abs(levelMeters - sampleLevelMeters);
		if (deltaMeters > SUSPICIOUS_JUMP_MAX_DELTA_METERS) {
			return "suspicious_jump";
		}
		const hoursApart = (currentMs - sampleMs) / MS_PER_HOUR;
		if (
			hoursApart >= MIN_RATE_COMPARISON_WINDOW_HOURS &&
			deltaMeters / hoursApart > SUSPICIOUS_JUMP_MAX_RATE_METERS_PER_HOUR
		) {
			return "suspicious_jump";
		}
	}
	return null;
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
	let selectedDeltaPeriodHours = raw.deltaPeriodHours;

	if (
		entry.role === "upstream" &&
		Number.isFinite(fetchedAtDate.getTime()) &&
		isSampleInFuture(raw.latest, fetchedAtDate)
	) {
		selectedSample = null;
		selectedDailyDelta = null;
		selectedDeltaPeriodHours = null;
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
	const qualityWarning = detectReadingQualityWarning(
		levelMeters,
		selectedSample,
		raw.series,
	);

	return hydrometryReadingSchema.parse({
		levelMeters,
		rawValue: normalizeZero(selectedSample.rawValue),
		rawUnit: selectedSample.rawUnit,
		dailyDeltaMeters,
		deltaPeriodHours: dailyDeltaMeters !== null ? selectedDeltaPeriodHours : null,
		qualityWarning,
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

function isObservedAtStale(
	observedAt: string,
	nowDate: Date,
	maxAgeMs: number,
): boolean {
	const observedAtMs = Date.parse(observedAt);
	const nowMs = nowDate.getTime();
	if (!Number.isFinite(observedAtMs)) {
		return true;
	}
	if (!Number.isFinite(nowMs)) {
		return false;
	}
	return nowMs - observedAtMs > maxAgeMs;
}

function isSampleStale(
	sample: RawObservationSample,
	nowDate: Date,
	maxAgeMs: number,
): boolean {
	return isObservedAtStale(sample.observedAt, nowDate, maxAgeMs);
}

function isUsableDmhIndexEntry(
	entry: DmhIndexSummaryEntry | undefined,
	nowDate: Date,
): entry is DmhIndexSummaryEntry {
	return (
		entry !== undefined &&
		entry.observedAt !== null &&
		entry.levelMeters !== null &&
		!isObservedAtStale(entry.observedAt, nowDate, DMH_MAX_OBSERVATION_AGE_MS)
	);
}

export async function ingestHydrometrySources(
	options: HydrometryIngestionOptions = {},
): Promise<HydrometryIngestionBatch> {
	const nowFn = options.now ?? (() => new Date());
	const nowDate = nowFn();
	const fetchedAt = nowDate.toISOString();
	const logger =
		options.logger ?? createLogger(["hydrometry", "ingestion"]);
	const targets = options.targets ?? {};
	const includePna = targets.pna ?? true;
	const includeIna = targets.ina ?? true;
	const includeDmhIndex = targets.dmhIndex ?? true;
	const includeDmhConcepcion = targets.dmhConcepcion ?? true;
	const inaWindowDays = targets.inaWindowDays;

	const nonProxiedInaEntries = STATION_CATALOG.filter(
		(entry) => !entry.isProxied && entry.agency === "ina_alerta5",
	);
	const nonProxiedDmhEntries = STATION_CATALOG.filter(
		(entry) => !entry.isProxied && entry.agency === "dmh_py",
	);
	const proxiedEntries = STATION_CATALOG.filter((entry) => entry.isProxied);
	const pnaEntry = nonProxiedInaEntries.find(
		(entry) => entry.id === PNA_STATION_ID,
	);
	const otherInaEntries = nonProxiedInaEntries.filter(
		(entry) => entry.id !== PNA_STATION_ID,
	);
	const dmhConcepcionEntry = nonProxiedDmhEntries.find(
		(entry) => entry.id === DMH_CONCEPCION_STATION_ID,
	);
	const dmhIndexEntries = nonProxiedDmhEntries.filter(
		(entry) => entry.id !== DMH_CONCEPCION_STATION_ID,
	);

	const includedInaEntries = includeIna ? otherInaEntries : [];
	const includedDmhEntries = [
		...(includeDmhIndex ? dmhIndexEntries : []),
		...(includeDmhConcepcion && dmhConcepcionEntry
			? [dmhConcepcionEntry]
			: []),
	];

	const includedStationIds = new Set<string>();
	if (includePna && pnaEntry) {
		includedStationIds.add(pnaEntry.id);
	}
	for (const entry of includedInaEntries) {
		includedStationIds.add(entry.id);
	}
	for (const entry of includedDmhEntries) {
		includedStationIds.add(entry.id);
	}
	for (const entry of proxiedEntries) {
		if (
			entry.proxySourceStationId !== null &&
			includedStationIds.has(entry.proxySourceStationId)
		) {
			includedStationIds.add(entry.id);
		}
	}

	const inaPayloadBySeriesId = new Map<string, RawAgencyPayload>();
	const inaErrorBySeriesId = new Map<string, string>();
	const dmhPayloadByCode = new Map<string, RawAgencyPayload>();
	const dmhErrorByCode = new Map<string, string>();
	const dmhUsedFallbackByCode = new Set<string>();
	const pnaState: {
		payload: RawAgencyPayload | null;
		error: string | null;
	} = { payload: null, error: null };

	const uniqueInaSeriesIds = Array.from(
		new Set(includedInaEntries.map((entry) => entry.externalRef)),
	);

	const runInaPipeline = async (): Promise<void> => {
		if (uniqueInaSeriesIds.length === 0) {
			return;
		}
		const settled = await Promise.allSettled(
			uniqueInaSeriesIds.map(async (seriesId) => {
				const payload = await fetchInaSeries(seriesId, {
					...options,
					...(inaWindowDays !== undefined ? { windowDays: inaWindowDays } : {}),
				});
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

	const runPnaPipeline = async (): Promise<void> => {
		if (!includePna) {
			return;
		}
		try {
			pnaState.payload = await fetchPnaPortReading(PNA_PILCOMAYO_PORT_NAME, {
				...options,
				portId: PNA_PILCOMAYO_PORT_ID,
			});
		} catch (error) {
			pnaState.error = formatErrorMessage(error);
			logger.warn("PNA port fetch failed", { error: pnaState.error });
		}
	};

	const runDmhPipeline = async (): Promise<void> => {
		if (includedDmhEntries.length === 0) {
			return;
		}
		let dmhIndexSummary: ReadonlyMap<string, DmhIndexSummaryEntry> | undefined;
		const needsIndexSummary =
			includeDmhIndex && dmhIndexEntries.length > 0;
		if (needsIndexSummary) {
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
		}

		const indexPayloadByCode = new Map<string, RawAgencyPayload>();
		const codesToFetchVermas = new Set<string>();

		for (const entry of includedDmhEntries) {
			const isUpstream = entry.id === DMH_CONCEPCION_STATION_ID;
			const summaryEntry = dmhIndexSummary?.get(entry.externalRef);
			if (
				!isUpstream &&
				isUsableDmhIndexEntry(summaryEntry, nowDate)
			) {
				indexPayloadByCode.set(
					entry.externalRef,
					createDmhPayloadFromIndexEntry(summaryEntry),
				);
				continue;
			}
			codesToFetchVermas.add(entry.externalRef);
			if (!isUpstream) {
				dmhUsedFallbackByCode.add(entry.externalRef);
			}
		}

		const vermasCodes = Array.from(codesToFetchVermas);
		const settled = await Promise.allSettled(
			vermasCodes.map(async (code) => {
				const payload = await fetchDmhStationSeries(code, {
					...options,
					indexSummary: dmhIndexSummary,
				});
				return { code, payload };
			}),
		);
		settled.forEach((outcome, idx) => {
			const code = vermasCodes[idx];
			if (outcome.status === "fulfilled") {
				dmhPayloadByCode.set(code, outcome.value.payload);
			} else {
				const message = formatErrorMessage(outcome.reason);
				dmhErrorByCode.set(code, message);
				logger.warn("DMH station fetch failed", { code, error: message });
			}
		});

		for (const [code, payload] of indexPayloadByCode) {
			dmhPayloadByCode.set(code, payload);
		}
	};

	await Promise.all([runInaPipeline(), runPnaPipeline(), runDmhPipeline()]);

	const rawByStationId = new Map<string, RawAgencyPayload>();
	const resultByStationId = new Map<string, StationIngestionResult>();

	const finalizeStationResult = (
		entry: ReadonlyStationCatalogEntry,
		raw: RawAgencyPayload | null,
		fetchError: string | null,
		usedFallback: boolean,
		maxObservationAgeMs: number,
		sourceLabel: string,
		missingObservationsMessage: string,
		normalizationErrorMessage: string,
	): void => {
		if (fetchError !== null) {
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: raw ? normalizeTrendPoints(raw.series, nowDate) : [],
				syncStatus: "error",
				error: fetchError,
				usedFallback,
			});
			return;
		}

		if (!raw || raw.latest === null) {
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: raw ? normalizeTrendPoints(raw.series, nowDate) : [],
				syncStatus: "error",
				error: missingObservationsMessage,
				usedFallback,
			});
			return;
		}

		if (isSampleStale(raw.latest, nowDate, maxObservationAgeMs)) {
			const error = `${sourceLabel} returned stale observation ${raw.latest.observedAt}`;
			logger.warn("Stale observation rejected", {
				stationId: entry.id,
				observedAt: raw.latest.observedAt,
				maxObservationAgeMs,
			});
			resultByStationId.set(entry.id, {
				station: entry,
				reading: null,
				trendPoints: [],
				syncStatus: "error",
				error,
				usedFallback,
			});
			return;
		}

		try {
			const reading = normalizeStationReading(entry, raw, fetchedAt);
			const trendPoints = normalizeTrendPoints(raw.series, nowDate);
			if (reading) {
				rawByStationId.set(entry.id, raw);
			}
			resultByStationId.set(entry.id, {
				station: entry,
				reading,
				trendPoints,
				syncStatus: reading ? "ok" : "error",
				error: reading ? null : normalizationErrorMessage,
				usedFallback,
			});
		} catch (error) {
			const message = formatErrorMessage(error);
			logger.error(`${sourceLabel} normalization failed`, {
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
	};

	if (includePna && pnaEntry) {
		let raw: RawAgencyPayload | null = null;
		let fetchError: string | null = null;
		let usedFallback = false;

		if (pnaState.payload !== null) {
			if (pnaState.payload.latest === null) {
				fetchError = `PNA ${PNA_PILCOMAYO_PORT_NAME} (${PNA_PILCOMAYO_PORT_ID}) reported unavailable reading`;
			} else if (
				isSampleStale(
					pnaState.payload.latest,
					nowDate,
					PNA_MAX_OBSERVATION_AGE_MS,
				)
			) {
				fetchError = `PNA ${PNA_PILCOMAYO_PORT_NAME} (${PNA_PILCOMAYO_PORT_ID}) returned stale observation ${pnaState.payload.latest.observedAt}`;
			} else {
				raw = pnaState.payload;
			}
		} else {
			fetchError =
				pnaState.error ?? `PNA ${PNA_PILCOMAYO_PORT_NAME} fetch failed`;
		}

		if (raw === null) {
			usedFallback = true;
			const primaryFailureReason =
				fetchError ?? `PNA ${PNA_PILCOMAYO_PORT_NAME} returned no observations`;
			try {
				const fallbackPayload = await fetchInaSeries(
					PNA_FALLBACK_SERIES_ID,
					{
						...options,
						windowDays: PNA_FALLBACK_WINDOW_DAYS,
					},
				);
				if (fallbackPayload.latest === null) {
					fetchError = `${primaryFailureReason}; INA fallback series ${PNA_FALLBACK_SERIES_ID} returned no observations`;
				} else if (
					isSampleStale(
						fallbackPayload.latest,
						nowDate,
						INA_MAX_OBSERVATION_AGE_MS,
					)
				) {
					fetchError = `${primaryFailureReason}; INA fallback series ${PNA_FALLBACK_SERIES_ID} returned stale observation ${fallbackPayload.latest.observedAt}`;
				} else {
					raw = fallbackPayload;
					fetchError = null;
				}
			} catch (fallbackError) {
				fetchError = `${primaryFailureReason}; INA fallback failed: ${formatErrorMessage(fallbackError)}`;
			}
		}

		finalizeStationResult(
			pnaEntry,
			raw,
			fetchError,
			usedFallback,
			INA_MAX_OBSERVATION_AGE_MS,
			"INA",
			`No valid observations returned for PNA station ${PNA_STATION_ID}`,
			"Failed to normalize INA reading",
		);
	}

	for (const entry of includedInaEntries) {
		finalizeStationResult(
			entry,
			inaPayloadBySeriesId.get(entry.externalRef) ?? null,
			inaErrorBySeriesId.get(entry.externalRef) ?? null,
			false,
			INA_MAX_OBSERVATION_AGE_MS,
			"INA",
			`No valid observations returned for INA series ${entry.externalRef}`,
			"Failed to normalize INA reading",
		);
	}

	for (const entry of includedDmhEntries) {
		finalizeStationResult(
			entry,
			dmhPayloadByCode.get(entry.externalRef) ?? null,
			dmhErrorByCode.get(entry.externalRef) ?? null,
			dmhUsedFallbackByCode.has(entry.externalRef),
			DMH_MAX_OBSERVATION_AGE_MS,
			"DMH",
			`No valid observations returned for DMH station ${entry.externalRef}`,
			"Failed to normalize DMH reading",
		);
	}

	for (const entry of proxiedEntries) {
		if (!includedStationIds.has(entry.id)) {
			continue;
		}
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

	const stationResults: StationIngestionResult[] = STATION_CATALOG.filter(
		(entry) => includedStationIds.has(entry.id),
	).map((entry) => {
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
	});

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
