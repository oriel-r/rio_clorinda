import { z } from "zod";
import type { RainGaugeSource } from "../../../../shared/weather";
import { INA_BASE_URL } from "../../hydrometry/sources/ina";
import {
	fetchAndReadWithTimeout,
	type SourceClientOptions,
} from "../../hydrometry/sources/types";

export const DMH_PRECIPITATION_URL =
	"https://www.meteorologia.gov.py/precipitacion-automatica/data.php";
export const INA_CLORINDA_RAIN_SERIES_ID = "9511";

export const DMH_PREFERRED_CODES = [
	"0000086217", // Centro Meteorológico Nacional
	"0000086218", // Aeropuerto Internacional Silvio Pettirossi
	"0000086209", // UCA Sta. Librada - Asunción
] as const;

export const DMH_GAUGE_MAX_AGE_MS = 3 * 3_600_000;
export const INA_GAUGE_MAX_AGE_MS = 26 * 3_600_000;

export interface RainGaugeReading {
	mm: number;
	source: RainGaugeSource;
	stationName: string;
	observedAt: string;
}

const dmhPrecipRowSchema = z.object({
	dmh_code: z.string().nullable().optional(),
	station_name: z.string().nullable().optional(),
	value: z.union([z.number(), z.string()]).nullable().optional(),
	last_observed: z.string().nullable().optional(),
	difference_in_hours: z.union([z.number(), z.string()]).nullable().optional(),
	tx_status: z.string().nullable().optional(),
});

const dmhPrecipResponseSchema = z.object({
	status: z.string().optional(),
	data: z.array(dmhPrecipRowSchema),
});

function roundOneDecimal(value: number): number {
	const rounded = Math.round(Math.max(0, value) * 10) / 10;
	return Object.is(rounded, -0) ? 0 : rounded;
}

function parseUtcTimestamp(raw: string | null | undefined): string | null {
	if (!raw) {
		return null;
	}
	const trimmed = raw.trim();
	if (!trimmed) {
		return null;
	}
	const normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
	const withZone = /Z$|[+-]\d{2}:?\d{2}$/i.test(normalized)
		? normalized
		: `${normalized}Z`;
	const ms = Date.parse(withZone);
	return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function parseFiniteNonNegative(raw: unknown): number | null {
	if (typeof raw === "number") {
		return Number.isFinite(raw) && raw >= 0 ? raw : null;
	}
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (!trimmed) {
			return null;
		}
		const num = Number(trimmed);
		return Number.isFinite(num) && num >= 0 ? num : null;
	}
	return null;
}

export function parseDmhAsuncionRainGauge(
	json: unknown,
	now: Date = new Date(),
): RainGaugeReading | null {
	const parsed = dmhPrecipResponseSchema.safeParse(json);
	if (!parsed.success) {
		return null;
	}
	const byCode = new Map(
		parsed.data.data
			.filter((row): row is typeof row & { dmh_code: string } =>
				typeof row.dmh_code === "string",
			)
			.map((row) => [row.dmh_code.trim(), row]),
	);

	const nowMs = now.getTime();
	for (const code of DMH_PREFERRED_CODES) {
		const row = byCode.get(code);
		if (!row) {
			continue;
		}
		if (row.tx_status?.trim().toLowerCase() !== "actualizado") {
			continue;
		}
		const diffHours = parseFiniteNonNegative(row.difference_in_hours);
		if (diffHours === null || diffHours > 3) {
			continue;
		}
		const mm = parseFiniteNonNegative(row.value);
		if (mm === null) {
			continue;
		}
		const observedAt = parseUtcTimestamp(row.last_observed);
		if (!observedAt) {
			continue;
		}
		const ageMs = nowMs - Date.parse(observedAt);
		if (ageMs > DMH_GAUGE_MAX_AGE_MS || ageMs < -3_600_000) {
			continue;
		}
		return {
			mm: roundOneDecimal(mm),
			source: "dmh_py",
			stationName: row.station_name?.trim() || "DMH Asunción",
			observedAt,
		};
	}

	return null;
}

export async function fetchDmhAsuncionRainGauge(
	options: SourceClientOptions = {},
): Promise<RainGaugeReading | null> {
	const now = options.now?.() ?? new Date();
	return fetchAndReadWithTimeout(
		DMH_PRECIPITATION_URL,
		options,
		{
			headers: { Accept: "application/json" },
		},
		async (response) => {
			if (!response.ok) {
				throw new Error(`DMH precipitation returned HTTP ${response.status}`);
			}
			const json: unknown = await response.json();
			return parseDmhAsuncionRainGauge(json, now);
		},
	);
}

const inaRainResponseSchema = z.object({
	estacion: z
		.object({
			nombre: z.string().nullable().optional(),
		})
		.nullable()
		.optional(),
	observaciones: z.array(
		z.object({
			timestart: z.unknown(),
			timeend: z.unknown().optional(),
			valor: z.unknown().optional(),
		}),
	),
});

export function parseInaClorindaRainGauge(
	json: unknown,
	now: Date = new Date(),
): RainGaugeReading | null {
	const parsed = inaRainResponseSchema.safeParse(json);
	if (!parsed.success) {
		return null;
	}
	const nowMs = now.getTime();
	let latest: { ms: number; observedAt: string; mm: number } | null = null;

	for (const obs of parsed.data.observaciones) {
		const mm = parseFiniteNonNegative(obs.valor);
		if (mm === null) {
			continue;
		}
		const rawTime =
			typeof obs.timeend === "string" && obs.timeend.trim()
				? obs.timeend
				: typeof obs.timestart === "string"
					? obs.timestart
					: null;
		const observedAt = parseUtcTimestamp(rawTime);
		if (!observedAt) {
			continue;
		}
		const ms = Date.parse(observedAt);
		if (!latest || ms > latest.ms) {
			latest = { ms, observedAt, mm };
		}
	}

	if (!latest) {
		return null;
	}
	const ageMs = nowMs - latest.ms;
	if (ageMs > INA_GAUGE_MAX_AGE_MS || ageMs < -3_600_000) {
		return null;
	}

	return {
		mm: roundOneDecimal(latest.mm),
		source: "ina_alerta5",
		stationName:
			parsed.data.estacion?.nombre?.trim() || "PN Pilcomayo - Piquete del 8",
		observedAt: latest.observedAt,
	};
}

export async function fetchInaClorindaRainGauge(
	options: SourceClientOptions = {},
): Promise<RainGaugeReading | null> {
	const now = options.now?.() ?? new Date();
	const start = new Date(now.getTime() - 48 * 3_600_000);
	const params = new URLSearchParams({
		timestart: start.toISOString(),
		timeend: now.toISOString(),
		format: "json",
	});
	const url = `${INA_BASE_URL}/obs/puntual/series/${INA_CLORINDA_RAIN_SERIES_ID}?${params.toString()}`;
	return fetchAndReadWithTimeout(
		url,
		options,
		{
			headers: { Accept: "application/json" },
		},
		async (response) => {
			if (!response.ok) {
				throw new Error(`INA precipitation returned HTTP ${response.status}`);
			}
			const json: unknown = await response.json();
			return parseInaClorindaRainGauge(json, now);
		},
	);
}
