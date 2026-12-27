import { z } from "zod";
import {
	coordinatesSchema,
	COUNTRY_CODES,
	countryCodeSchema,
	isoUtcDatetimeSchema,
} from "./hydrometry";

export const WEATHER_CITY_IDS = ["clorinda", "asuncion"] as const;
export const weatherCityIdSchema = z.enum(WEATHER_CITY_IDS);
export type WeatherCityId = z.infer<typeof weatherCityIdSchema>;

export const WEATHER_SYNC_STATUSES = [
	"ok",
	"stale",
	"error",
	"pending",
] as const;
export const weatherSyncStatusSchema = z.enum(WEATHER_SYNC_STATUSES);
export type WeatherSyncStatus = z.infer<typeof weatherSyncStatusSchema>;

export const WEATHER_ALERT_SEVERITIES = ["yellow", "orange", "red"] as const;
export const weatherAlertSeveritySchema = z.enum(WEATHER_ALERT_SEVERITIES);
export type WeatherAlertSeverity = z.infer<typeof weatherAlertSeveritySchema>;

export const WEATHER_ALERT_ORIGINS = ["official", "automatic"] as const;
export const weatherAlertOriginSchema = z.enum(WEATHER_ALERT_ORIGINS);
export type WeatherAlertOrigin = z.infer<typeof weatherAlertOriginSchema>;

export const WEATHER_ALERT_AGENCIES = [
	"smn_ar",
	"dmh_py",
	"open_meteo",
] as const;
export const weatherAlertAgencySchema = z.enum(WEATHER_ALERT_AGENCIES);
export type WeatherAlertAgency = z.infer<typeof weatherAlertAgencySchema>;

export const RAINFALL_SOURCES = [
	"ina_alerta5",
	"dmh_py",
	"open_meteo",
] as const;
export const rainfallSourceSchema = z.enum(RAINFALL_SOURCES);
export type RainfallSource = z.infer<typeof rainfallSourceSchema>;

export const RAIN_GAUGE_SOURCES = ["ina_alerta5", "dmh_py"] as const;
export const rainGaugeSourceSchema = z.enum(RAIN_GAUGE_SOURCES);
export type RainGaugeSource = z.infer<typeof rainGaugeSourceSchema>;

export const AUTO_ALERT_RAIN_24H_MM = 25;
export const AUTO_ALERT_HEAVY_RAIN_24H_MM = 60;
export const AUTO_ALERT_GUSTS_KMH = 55;
export const AUTO_ALERT_SEVERE_GUSTS_KMH = 80;
export const THUNDERSTORM_WMO_CODES: ReadonlySet<number> = new Set([
	95, 96, 99,
]);

export interface WeatherCityCatalogEntry {
	readonly id: WeatherCityId;
	readonly name: string;
	readonly country: (typeof COUNTRY_CODES)[number];
	readonly coordinates: readonly [number, number];
	readonly timezone: string;
}

export const WEATHER_CITY_CATALOG: readonly WeatherCityCatalogEntry[] =
	Object.freeze([
		Object.freeze({
			id: "clorinda",
			name: "Clorinda",
			country: "AR",
			coordinates: Object.freeze([-57.7185, -25.2848] as const),
			timezone: "America/Argentina/Buenos_Aires",
		}),
		Object.freeze({
			id: "asuncion",
			name: "Asunción",
			country: "PY",
			coordinates: Object.freeze([-57.5759, -25.2637] as const),
			timezone: "America/Asuncion",
		}),
	]);

export const WEATHER_CITY_CATALOG_BY_ID: ReadonlyMap<
	WeatherCityId,
	WeatherCityCatalogEntry
> = new Map(WEATHER_CITY_CATALOG.map((entry) => [entry.id, entry]));

const nonBlankStringSchema = z
	.string()
	.min(1)
	.refine((value) => value.trim().length > 0, {
		message: "String must not be blank or whitespace-only",
	});

const isoLocalDateSchema = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date string");

export const weatherAlertSchema = z.strictObject({
	id: nonBlankStringSchema,
	severity: weatherAlertSeveritySchema,
	origin: weatherAlertOriginSchema,
	agency: weatherAlertAgencySchema,
	title: nonBlankStringSchema,
	description: z.string().nullable(),
	issuedAt: isoUtcDatetimeSchema.nullable(),
	startsAt: isoUtcDatetimeSchema.nullable(),
	expiresAt: isoUtcDatetimeSchema.nullable(),
	sourceUrl: z.url().nullable(),
});
export type WeatherAlert = z.infer<typeof weatherAlertSchema>;

export const weatherCurrentSchema = z.strictObject({
	temperatureC: z.number().finite(),
	apparentTemperatureC: z.number().finite().nullable(),
	relativeHumidityPct: z.number().finite().min(0).max(100).nullable(),
	weatherCode: z.number().int().min(0).max(99),
	windSpeedKmh: z.number().finite().min(0),
	windGustsKmh: z.number().finite().min(0),
	precipitationNowMm: z.number().finite().min(0),
	observedAt: isoUtcDatetimeSchema,
});
export type WeatherCurrent = z.infer<typeof weatherCurrentSchema>;

export const weatherRainfallSchema = z.strictObject({
	fallen24hMm: z.number().finite().min(0),
	fallen24hSource: rainfallSourceSchema,
	fallen24hStationName: z.string().min(1).nullable(),
	fallen24hObservedAt: isoUtcDatetimeSchema.nullable(),
	forecastTodayMm: z.number().finite().min(0),
	forecastTodayProbabilityPct: z.number().finite().min(0).max(100).nullable(),
	forecastTomorrowMm: z.number().finite().min(0),
	forecastTomorrowProbabilityPct: z
		.number()
		.finite()
		.min(0)
		.max(100)
		.nullable(),
});
export type WeatherRainfall = z.infer<typeof weatherRainfallSchema>;

export const weatherDailyForecastSchema = z.strictObject({
	date: isoLocalDateSchema,
	weatherCode: z.number().int().min(0).max(99),
	tempMinC: z.number().finite(),
	tempMaxC: z.number().finite(),
	precipitationMm: z.number().finite().min(0),
	precipitationProbabilityPct: z.number().finite().min(0).max(100).nullable(),
	windGustsMaxKmh: z.number().finite().min(0).nullable(),
});
export type WeatherDailyForecast = z.infer<typeof weatherDailyForecastSchema>;

export const weatherCitySnapshotSchema = z.strictObject({
	id: weatherCityIdSchema,
	name: nonBlankStringSchema,
	country: countryCodeSchema,
	coordinates: coordinatesSchema,
	current: weatherCurrentSchema.nullable(),
	rainfall: weatherRainfallSchema.nullable(),
	dailyForecast: z.array(weatherDailyForecastSchema).max(5),
	alerts: z.array(weatherAlertSchema),
	forecastAlerts: z.array(weatherAlertSchema).optional(),
	syncStatus: weatherSyncStatusSchema,
	lastError: z.string().nullable(),
	fetchedAt: isoUtcDatetimeSchema.nullable(),
});
export type WeatherCitySnapshot = z.infer<typeof weatherCitySnapshotSchema>;

export const weatherSnapshotResponseSchema = z
	.strictObject({
		generatedAt: isoUtcDatetimeSchema,
		lastSyncAt: isoUtcDatetimeSchema.nullable(),
		lastSuccessfulSyncAt: isoUtcDatetimeSchema.nullable(),
		cities: z.array(weatherCitySnapshotSchema),
	})
	.superRefine((snapshot, ctx) => {
		const seen = new Set<WeatherCityId>();
		snapshot.cities.forEach((city, index) => {
			if (seen.has(city.id)) {
				ctx.addIssue({
					code: "custom",
					path: ["cities", index, "id"],
					message: `Duplicate city id in weather snapshot: ${city.id}`,
				});
			} else {
				seen.add(city.id);
			}
		});
	});
export type WeatherSnapshotResponse = z.infer<
	typeof weatherSnapshotResponseSchema
>;

export const WEATHER_ALERT_LOOKAHEAD_MS = 24 * 3_600_000;

const ALERT_SEVERITY_RANK: Record<WeatherAlertSeverity, number> = {
	yellow: 1,
	orange: 2,
	red: 3,
};

function parseOptionalTimestampMs(iso: string | null): number | null {
	if (!iso) {
		return null;
	}
	const ms = Date.parse(iso);
	return Number.isFinite(ms) ? ms : null;
}

function isWeatherAlertCurrentlyActive(
	alert: Pick<WeatherAlert, "startsAt">,
	nowMs: number,
): boolean {
	const startMs = parseOptionalTimestampMs(alert.startsAt);
	return startMs === null || startMs <= nowMs;
}

function normalizeAlertPhenomenonKey(
	alert: Pick<WeatherAlert, "agency" | "title">,
): string {
	const phenomenon = alert.title
		.replace(/^alerta\s+(?:amarilla|naranja|roja)\s*:\s*/i, "")
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
	return `${alert.agency}|${phenomenon}`;
}

function compareWeatherAlerts(
	a: WeatherAlert,
	b: WeatherAlert,
	nowMs: number,
): number {
	const severityDiff =
		ALERT_SEVERITY_RANK[b.severity] - ALERT_SEVERITY_RANK[a.severity];
	if (severityDiff !== 0) {
		return severityDiff;
	}

	const aActive = isWeatherAlertCurrentlyActive(a, nowMs);
	const bActive = isWeatherAlertCurrentlyActive(b, nowMs);
	if (aActive !== bActive) {
		return aActive ? -1 : 1;
	}

	const aIssued = parseOptionalTimestampMs(a.issuedAt) ?? -Infinity;
	const bIssued = parseOptionalTimestampMs(b.issuedAt) ?? -Infinity;
	const aStart = parseOptionalTimestampMs(a.startsAt) ?? -Infinity;
	const bStart = parseOptionalTimestampMs(b.startsAt) ?? -Infinity;
	const aExpires = parseOptionalTimestampMs(a.expiresAt) ?? Infinity;
	const bExpires = parseOptionalTimestampMs(b.expiresAt) ?? Infinity;

	if (!aActive && !bActive) {
		if (aStart !== bStart) {
			return aStart < bStart ? -1 : 1;
		}
		if (aIssued !== bIssued) {
			return aIssued > bIssued ? -1 : 1;
		}
		if (aExpires !== bExpires) {
			return aExpires < bExpires ? -1 : 1;
		}
	} else {
		if (aIssued !== bIssued) {
			return aIssued > bIssued ? -1 : 1;
		}
		if (aStart !== bStart) {
			return aStart < bStart ? -1 : 1;
		}
		if (aExpires !== bExpires) {
			return aExpires < bExpires ? -1 : 1;
		}
	}

	return a.id.localeCompare(b.id);
}

export function sortWeatherAlertsBySeverity(
	alerts: readonly WeatherAlert[],
	nowMs: number = Date.now(),
): WeatherAlert[] {
	return [...alerts].sort((a, b) => compareWeatherAlerts(a, b, nowMs));
}

export function isWeatherAlertStarted(
	alert: Pick<WeatherAlert, "startsAt">,
	nowMs: number = Date.now(),
): boolean {
	return isWeatherAlertCurrentlyActive(alert, nowMs);
}

export function getWeatherCityTimezone(cityId: WeatherCityId): string {
	return (
		WEATHER_CITY_CATALOG_BY_ID.get(cityId)?.timezone ??
		"America/Argentina/Buenos_Aires"
	);
}

export interface SelectActiveWeatherAlertsOptions {
	filterExpired?: boolean;
}

export function selectActiveWeatherAlerts(
	alerts: readonly WeatherAlert[],
	nowMs: number = Date.now(),
	options: SelectActiveWeatherAlertsOptions = {},
): WeatherAlert[] {
	const filterExpired = options.filterExpired ?? true;
	const winners = new Map<string, WeatherAlert>();

	for (const alert of alerts) {
		if (filterExpired) {
			const expiresMs = parseOptionalTimestampMs(alert.expiresAt);
			if (expiresMs !== null && expiresMs <= nowMs) {
				continue;
			}
		}
		if (!isWeatherAlertStarted(alert, nowMs)) {
			continue;
		}
		const key = normalizeAlertPhenomenonKey(alert);
		const existing = winners.get(key);
		if (!existing || compareWeatherAlerts(alert, existing, nowMs) < 0) {
			winners.set(key, alert);
		}
	}

	return sortWeatherAlertsBySeverity(Array.from(winners.values()), nowMs);
}

export interface ForecastDayAlertGroup {
	key: string;
	severity: WeatherAlertSeverity;
	origin: WeatherAlertOrigin;
	agency: WeatherAlertAgency;
	title: string;
	description: string | null;
	sourceUrl: string | null;
	alerts: WeatherAlert[];
}

const localDateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getLocalDateFormatter(timezone: string): Intl.DateTimeFormat {
	let formatter = localDateFormatterCache.get(timezone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone: timezone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		});
		localDateFormatterCache.set(timezone, formatter);
	}
	return formatter;
}

function formatTimestampToLocalIsoDate(ms: number, timezone: string): string {
	const parts = getLocalDateFormatter(timezone).formatToParts(new Date(ms));
	const year = parts.find((part) => part.type === "year")?.value ?? "";
	const month = parts.find((part) => part.type === "month")?.value ?? "";
	const day = parts.find((part) => part.type === "day")?.value ?? "";
	return `${year}-${month}-${day}`;
}

export function groupWeatherAlertsByForecastDay(
	alerts: readonly WeatherAlert[],
	forecastDates: readonly string[],
	timezone: string,
	nowMs: number = Date.now(),
): ReadonlyMap<string, ForecastDayAlertGroup[]> {
	const result = new Map<string, ForecastDayAlertGroup[]>();
	if (forecastDates.length === 0 || alerts.length === 0) {
		return result;
	}

	const perDayPhenomena = new Map<string, Map<string, Map<string, WeatherAlert>>>();

	const addAlertToDay = (date: string, alert: WeatherAlert) => {
		let dayMap = perDayPhenomena.get(date);
		if (!dayMap) {
			dayMap = new Map();
			perDayPhenomena.set(date, dayMap);
		}
		const phenomenonKey = normalizeAlertPhenomenonKey(alert);
		let windowMap = dayMap.get(phenomenonKey);
		if (!windowMap) {
			windowMap = new Map();
			dayMap.set(phenomenonKey, windowMap);
		}
		const windowKey = `${alert.severity}|${alert.startsAt ?? ""}|${alert.expiresAt ?? ""}`;
		const existing = windowMap.get(windowKey);
		if (!existing) {
			windowMap.set(windowKey, alert);
			return;
		}
		const existingIssued = parseOptionalTimestampMs(existing.issuedAt) ?? -Infinity;
		const nextIssued = parseOptionalTimestampMs(alert.issuedAt) ?? -Infinity;
		if (nextIssued > existingIssued) {
			windowMap.set(windowKey, alert);
		}
	};

	for (const alert of alerts) {
		const rawStartMs = parseOptionalTimestampMs(alert.startsAt);
		const rawEndMs = parseOptionalTimestampMs(alert.expiresAt);

		if (rawStartMs === null && rawEndMs === null) {
			const today = forecastDates[0];
			if (today) {
				addAlertToDay(today, alert);
			}
			continue;
		}

		const startMs = rawStartMs ?? nowMs;
		const startDate = formatTimestampToLocalIsoDate(startMs, timezone);
		const endDate =
			rawEndMs !== null
				? formatTimestampToLocalIsoDate(
						rawEndMs > startMs ? rawEndMs - 1 : rawEndMs,
						timezone,
					)
				: startDate;

		for (const date of forecastDates) {
			if (date >= startDate && date <= endDate) {
				addAlertToDay(date, alert);
			}
		}
	}

	for (const [date, dayMap] of perDayPhenomena.entries()) {
		const groups: Array<{ group: ForecastDayAlertGroup; best: WeatherAlert }> = [];

		for (const [key, windowMap] of dayMap.entries()) {
			const sortedAlerts = Array.from(windowMap.values()).sort((a, b) => {
				const aStart = parseOptionalTimestampMs(a.startsAt) ?? -Infinity;
				const bStart = parseOptionalTimestampMs(b.startsAt) ?? -Infinity;
				if (aStart !== bStart) {
					return aStart < bStart ? -1 : 1;
				}
				const aExpires = parseOptionalTimestampMs(a.expiresAt) ?? Infinity;
				const bExpires = parseOptionalTimestampMs(b.expiresAt) ?? Infinity;
				if (aExpires !== bExpires) {
					return aExpires < bExpires ? -1 : 1;
				}
				const aIssued = parseOptionalTimestampMs(a.issuedAt) ?? -Infinity;
				const bIssued = parseOptionalTimestampMs(b.issuedAt) ?? -Infinity;
				if (aIssued !== bIssued) {
					return aIssued > bIssued ? -1 : 1;
				}
				return a.id.localeCompare(b.id);
			});

			let best = sortedAlerts[0];
			if (!best) {
				continue;
			}
			for (let i = 1; i < sortedAlerts.length; i += 1) {
				const candidate = sortedAlerts[i];
				if (candidate && compareWeatherAlerts(candidate, best, nowMs) < 0) {
					best = candidate;
				}
			}

			groups.push({
				best,
				group: {
					key,
					severity: best.severity,
					origin: best.origin,
					agency: best.agency,
					title: best.title,
					description: best.description,
					sourceUrl: best.sourceUrl,
					alerts: sortedAlerts,
				},
			});
		}

		groups.sort((a, b) => compareWeatherAlerts(a.best, b.best, nowMs));
		result.set(
			date,
			groups.map((item) => item.group),
		);
	}

	return result;
}

export function selectRelevantWeatherAlerts(
	alerts: readonly WeatherAlert[],
	nowMs: number = Date.now(),
	lookaheadMs: number = WEATHER_ALERT_LOOKAHEAD_MS,
): WeatherAlert[] {
	const lookaheadEndMs = nowMs + lookaheadMs;
	const winners = new Map<string, WeatherAlert>();

	for (const alert of alerts) {
		const expiresMs = parseOptionalTimestampMs(alert.expiresAt);
		if (expiresMs !== null && expiresMs <= nowMs) {
			continue;
		}
		const startMs = parseOptionalTimestampMs(alert.startsAt);
		if (startMs !== null && startMs > lookaheadEndMs) {
			continue;
		}

		const key = normalizeAlertPhenomenonKey(alert);
		const existing = winners.get(key);
		if (!existing || compareWeatherAlerts(alert, existing, nowMs) < 0) {
			winners.set(key, alert);
		}
	}

	return sortWeatherAlertsBySeverity(Array.from(winners.values()), nowMs);
}

export function getHighestAlertSeverity(
	alerts: readonly Pick<WeatherAlert, "severity">[],
): WeatherAlertSeverity | null {
	let highest: WeatherAlertSeverity | null = null;
	for (const alert of alerts) {
		if (
			highest === null ||
			ALERT_SEVERITY_RANK[alert.severity] > ALERT_SEVERITY_RANK[highest]
		) {
			highest = alert.severity;
		}
	}
	return highest;
}

function formatTriggerMm(mm: number): string {
	const rounded = Math.round(mm * 10) / 10;
	return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} mm`;
}

export interface ComputeAutomaticStormAlertInput {
	cityId: WeatherCityId;
	current: WeatherCurrent | null;
	rainfall: WeatherRainfall | null;
	dailyForecast: readonly WeatherDailyForecast[];
	officialAlerts: readonly WeatherAlert[];
}

export function computeAutomaticStormAlert(
	input: ComputeAutomaticStormAlertInput,
): WeatherAlert | null {
	if (input.officialAlerts.length > 0) {
		return null;
	}

	const { cityId, current, rainfall, dailyForecast } = input;
	const todayForecast = dailyForecast[0] ?? null;

	const hasThunderstorm =
		(current !== null && THUNDERSTORM_WMO_CODES.has(current.weatherCode)) ||
		(todayForecast !== null &&
			THUNDERSTORM_WMO_CODES.has(todayForecast.weatherCode));

	const fallen24hMm = rainfall?.fallen24hMm ?? 0;
	const forecastTodayMm = rainfall?.forecastTodayMm ?? 0;
	const forecastTomorrowMm = rainfall?.forecastTomorrowMm ?? 0;
	const maxRainMm = Math.max(fallen24hMm, forecastTodayMm, forecastTomorrowMm);

	const currentGustsKmh = current?.windGustsKmh ?? 0;
	const todayGustsMaxKmh = todayForecast?.windGustsMaxKmh ?? 0;
	const maxGustsKmh = Math.max(currentGustsKmh, todayGustsMaxKmh);

	const hasHeavyRain = maxRainMm >= AUTO_ALERT_RAIN_24H_MM;
	const hasStrongGusts = maxGustsKmh >= AUTO_ALERT_GUSTS_KMH;

	if (!hasThunderstorm && !hasHeavyRain && !hasStrongGusts) {
		return null;
	}

	const severity: WeatherAlertSeverity =
		maxRainMm >= AUTO_ALERT_HEAVY_RAIN_24H_MM ||
		maxGustsKmh >= AUTO_ALERT_SEVERE_GUSTS_KMH
			? "orange"
			: "yellow";

	const title = hasThunderstorm
		? "Tormenta eléctrica prevista"
		: hasHeavyRain
			? "Lluvias fuertes"
			: "Ráfagas fuertes";

	const reasons: string[] = [];
	if (hasThunderstorm) {
		reasons.push("actividad eléctrica en la zona");
	}
	if (fallen24hMm >= AUTO_ALERT_RAIN_24H_MM) {
		reasons.push(`${formatTriggerMm(fallen24hMm)} caídos en 24 h`);
	}
	if (forecastTodayMm >= AUTO_ALERT_RAIN_24H_MM) {
		reasons.push(`${formatTriggerMm(forecastTodayMm)} previstos hoy`);
	}
	if (forecastTomorrowMm >= AUTO_ALERT_RAIN_24H_MM) {
		reasons.push(`${formatTriggerMm(forecastTomorrowMm)} previstos mañana`);
	}
	if (hasStrongGusts) {
		reasons.push(`ráfagas de hasta ${Math.round(maxGustsKmh)} km/h`);
	}

	const description = `Aviso automático basado en pronóstico (Open-Meteo): ${reasons.join(", ")}.`;

	return {
		id: `auto:${cityId}:${severity}`,
		severity,
		origin: "automatic",
		agency: "open_meteo",
		title,
		description,
		issuedAt: current?.observedAt ?? null,
		startsAt: null,
		expiresAt: null,
		sourceUrl: null,
	};
}
