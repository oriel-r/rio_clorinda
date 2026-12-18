import { z } from "zod";
import type { RawUnit } from "../../../../shared/hydrometry";
import {
	fetchAndReadWithTimeout,
	type RawAgencyPayload,
	type RawObservationSample,
	type SourceClientOptions,
} from "./types";

export const INA_BASE_URL = "https://alerta.ina.gob.ar/a5";
export const DEFAULT_INA_WINDOW_DAYS = 8;

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const TARGET_DAILY_DELTA_HOURS = 24;
const MIN_DAILY_DELTA_MS = 18 * MS_PER_HOUR;
const PRIMARY_MAX_DAILY_DELTA_MS = 30 * MS_PER_HOUR;
const FALLBACK_MAX_DAILY_DELTA_MS = 36 * MS_PER_HOUR;

export class InaSourceError extends Error {
	readonly seriesId: string;
	readonly status?: number;
	override readonly cause?: unknown;

	constructor(
		message: string,
		seriesId: string,
		options?: { status?: number; cause?: unknown },
	) {
		super(message);
		this.name = "InaSourceError";
		this.seriesId = seriesId;
		this.status = options?.status;
		this.cause = options?.cause;
	}
}

const inaObservationSchema = z.object({
	timestart: z.unknown(),
	timeend: z.unknown().optional(),
	timeupdate: z.unknown().optional(),
	valor: z.unknown().optional(),
});

const inaSeriesResponseSchema = z.object({
	id: z.union([z.number(), z.string()]).optional(),
	unidades: z
		.object({
			abrev: z.string().nullable().optional(),
			nombre: z.string().nullable().optional(),
		})
		.nullable()
		.optional(),
	estacion: z
		.object({
			nombre: z.string().nullable().optional(),
			nivel_alerta: z.number().finite().nullable().optional(),
			nivel_evacuacion: z.number().finite().nullable().optional(),
			nivel_aguas_bajas: z.number().finite().nullable().optional(),
		})
		.nullable()
		.optional(),
	observaciones: z.array(inaObservationSchema),
});

function resolveInaUnit(
	unidades:
		| {
				abrev?: string | null;
				nombre?: string | null;
		  }
		| null
		| undefined,
): RawUnit {
	const abrev = unidades?.abrev?.trim().toLowerCase();
	if (abrev === "cm") {
		return "cm";
	}
	if (abrev === "m") {
		return "m";
	}
	const nombre = unidades?.nombre?.trim().toLowerCase();
	if (nombre && (nombre === "cm" || nombre.includes("centimetr") || nombre.includes("centímetr"))) {
		return "cm";
	}
	return "m";
}

function normalizeZero(value: number): number {
	return Object.is(value, -0) ? 0 : value;
}

function parseFiniteNumericValor(valor: unknown): number | null {
	if (typeof valor === "number") {
		return Number.isFinite(valor) ? normalizeZero(valor) : null;
	}
	if (typeof valor === "string") {
		const trimmed = valor.trim();
		if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) {
			return null;
		}
		const parsed = Number(trimmed);
		return Number.isFinite(parsed) ? normalizeZero(parsed) : null;
	}
	return null;
}

function roundToThreeDecimals(value: number): number {
	const rounded = Math.round(value * 1000) / 1000;
	return Object.is(rounded, -0) ? 0 : rounded;
}

function computeDailyDeltaRaw(
	series: readonly RawObservationSample[],
): { value: number; unit: RawUnit } | null {
	if (series.length < 2) {
		return null;
	}

	const latest = series[series.length - 1];
	const latestMs = Date.parse(latest.observedAt);
	const targetDeltaMs = TARGET_DAILY_DELTA_HOURS * MS_PER_HOUR;

	const findBestPrior = (maxDeltaMs: number): RawObservationSample | null => {
		let bestSample: RawObservationSample | null = null;
		let bestDistance = Number.POSITIVE_INFINITY;

		for (let i = series.length - 2; i >= 0; i -= 1) {
			const candidate = series[i];
			const deltaMs = latestMs - Date.parse(candidate.observedAt);
			if (deltaMs < MIN_DAILY_DELTA_MS) {
				continue;
			}
			if (deltaMs > maxDeltaMs) {
				break;
			}
			const distance = Math.abs(deltaMs - targetDeltaMs);
			if (distance < bestDistance) {
				bestDistance = distance;
				bestSample = candidate;
			}
		}

		return bestSample;
	};

	const prior =
		findBestPrior(PRIMARY_MAX_DAILY_DELTA_MS) ??
		findBestPrior(FALLBACK_MAX_DAILY_DELTA_MS);
	if (!prior) {
		return null;
	}

	return {
		value: roundToThreeDecimals(latest.rawValue - prior.rawValue),
		unit: latest.rawUnit,
	};
}

export function parseInaSeriesPayload(
	payload: unknown,
	seriesId: string,
): RawAgencyPayload {
	const parsed = inaSeriesResponseSchema.safeParse(payload);
	if (!parsed.success) {
		throw new InaSourceError(
			`Invalid INA Alerta5 response schema for series ${seriesId}: ${parsed.error.message}`,
			seriesId,
			{ cause: parsed.error },
		);
	}

	const data = parsed.data;
	const rawUnit = resolveInaUnit(data.unidades);
	const deduplicatedByTimestamp = new Map<string, RawObservationSample>();

	for (const obs of data.observaciones) {
		if (typeof obs.timestart !== "string" || obs.timestart.trim().length === 0) {
			continue;
		}
		const timestampMs = Date.parse(obs.timestart);
		if (!Number.isFinite(timestampMs)) {
			continue;
		}
		const numericValue = parseFiniteNumericValor(obs.valor);
		if (numericValue === null) {
			continue;
		}

		const observedAt = new Date(timestampMs).toISOString();
		deduplicatedByTimestamp.set(observedAt, {
			rawValue: numericValue,
			rawUnit,
			observedAt,
			timePrecision: "instant",
		});
	}

	const series = Array.from(deduplicatedByTimestamp.values()).sort(
		(a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt),
	);
	const latest = series.length > 0 ? series[series.length - 1] : null;
	const dailyDeltaRaw = computeDailyDeltaRaw(series);

	const estacion = data.estacion;
	const sourceThresholds = estacion
		? {
				lowWaterLevelMeters: estacion.nivel_aguas_bajas ?? null,
				alertLevelMeters: estacion.nivel_alerta ?? null,
				evacuationLevelMeters: estacion.nivel_evacuacion ?? null,
			}
		: undefined;

	return {
		sourceAgency: "ina_alerta5",
		externalRef: seriesId,
		stationName: estacion?.nombre?.trim() || undefined,
		latest,
		dailyDeltaRaw,
		deltaPeriodHours: dailyDeltaRaw !== null ? 24 : null,
		series,
		sourceThresholds,
	};
}

export async function fetchInaSeries(
	seriesId: string,
	options: SourceClientOptions & { windowDays?: number } = {},
): Promise<RawAgencyPayload> {
	const trimmedSeriesId = seriesId.trim();
	if (trimmedSeriesId.length === 0) {
		throw new InaSourceError("INA seriesId must be non-empty", seriesId);
	}

	const now = options.now ?? (() => new Date());
	const windowDays = options.windowDays ?? DEFAULT_INA_WINDOW_DAYS;
	const endDate = now();
	const startDate = new Date(endDate.getTime() - windowDays * MS_PER_DAY);

	const params = new URLSearchParams({
		timestart: startDate.toISOString(),
		timeend: endDate.toISOString(),
		format: "json",
	});
	const url = `${INA_BASE_URL}/obs/puntual/series/${encodeURIComponent(trimmedSeriesId)}?${params.toString()}`;

	let jsonPayload: unknown;
	try {
		jsonPayload = await fetchAndReadWithTimeout(
			url,
			options,
			{
				headers: {
					Accept: "application/json",
				},
			},
			async (response) => {
				if (!response.ok) {
					let bodySnippet: string;
					try {
						bodySnippet = (await response.text()).slice(0, 200);
					} catch {
						bodySnippet = "";
					}
					throw new InaSourceError(
						`INA HTTP ${response.status} for series ${trimmedSeriesId}${bodySnippet ? `: ${bodySnippet}` : ""}`,
						trimmedSeriesId,
						{ status: response.status },
					);
				}

				try {
					return (await response.json()) as unknown;
				} catch (error) {
					throw new InaSourceError(
						`Malformed JSON from INA for series ${trimmedSeriesId}`,
						trimmedSeriesId,
						{ status: response.status, cause: error },
					);
				}
			},
		);
	} catch (error) {
		if (error instanceof InaSourceError) {
			throw error;
		}
		const message =
			error instanceof Error ? error.message : "Unknown network error";
		throw new InaSourceError(
			`INA request failed for series ${trimmedSeriesId}: ${message}`,
			trimmedSeriesId,
			{ cause: error },
		);
	}

	return parseInaSeriesPayload(jsonPayload, trimmedSeriesId);
}
