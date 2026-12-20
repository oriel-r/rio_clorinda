import { z } from "zod";
import {
	WEATHER_CITY_CATALOG,
	type WeatherCityId,
	weatherCurrentSchema,
	weatherDailyForecastSchema,
} from "../../../../shared/weather";
import {
	TIMEZONE_BUENOS_AIRES,
	zonedWallClockToUtcIso,
} from "../../hydrometry/sources/timezone";
import {
	fetchAndReadWithTimeout,
	type SourceClientOptions,
} from "../../hydrometry/sources/types";

export const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

export const openMeteoCityPayloadSchema = z.strictObject({
	current: weatherCurrentSchema,
	openMeteoFallen24hMm: z.number().finite().min(0),
	forecastTodayMm: z.number().finite().min(0),
	forecastTodayProbabilityPct: z.number().finite().min(0).max(100).nullable(),
	forecastTomorrowMm: z.number().finite().min(0),
	forecastTomorrowProbabilityPct: z
		.number()
		.finite()
		.min(0)
		.max(100)
		.nullable(),
	dailyForecast: z.array(weatherDailyForecastSchema).max(5),
});
export type OpenMeteoCityPayload = z.infer<typeof openMeteoCityPayloadSchema>;

const openMeteoLocationSchema = z.object({
	current: z.object({
		time: z.string(),
		temperature_2m: z.number().finite(),
		relative_humidity_2m: z.number().finite().nullable().optional(),
		apparent_temperature: z.number().finite().nullable().optional(),
		precipitation: z.number().finite().nullable().optional(),
		rain: z.number().finite().nullable().optional(),
		weather_code: z.number().finite(),
		wind_speed_10m: z.number().finite(),
		wind_gusts_10m: z.number().finite(),
	}),
	hourly: z.object({
		time: z.array(z.string()),
		precipitation: z.array(z.number().finite().nullable()),
	}),
	daily: z.object({
		time: z.array(z.string()),
		weather_code: z.array(z.number().finite().nullable()),
		temperature_2m_max: z.array(z.number().finite().nullable()),
		temperature_2m_min: z.array(z.number().finite().nullable()),
		precipitation_sum: z.array(z.number().finite().nullable()),
		precipitation_probability_max: z
			.array(z.number().finite().nullable())
			.optional(),
		wind_gusts_10m_max: z.array(z.number().finite().nullable()).optional(),
	}),
});

type RawOpenMeteoLocation = z.infer<typeof openMeteoLocationSchema>;

function roundOneDecimal(value: number): number {
	const rounded = Math.round(Math.max(0, value) * 10) / 10;
	return Object.is(rounded, -0) ? 0 : rounded;
}

function clampWmoCode(code: number): number {
	const int = Math.round(code);
	return Math.min(99, Math.max(0, int));
}

function clampPercent(value: number | null | undefined): number | null {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return null;
	}
	return Math.min(100, Math.max(0, Math.round(value)));
}

function parseOpenMeteoWallClockToUtcIso(raw: string): string {
	const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
		raw.trim(),
	);
	if (!match) {
		throw new Error(`Invalid Open-Meteo local timestamp: ${raw}`);
	}
	return zonedWallClockToUtcIso(
		{
			year: Number.parseInt(match[1], 10),
			month: Number.parseInt(match[2], 10),
			day: Number.parseInt(match[3], 10),
			hour: Number.parseInt(match[4], 10),
			minute: Number.parseInt(match[5], 10),
			second: match[6] ? Number.parseInt(match[6], 10) : 0,
		},
		TIMEZONE_BUENOS_AIRES,
	);
}

function computeRolling24hPrecipitationMm(
	hourly: RawOpenMeteoLocation["hourly"],
	currentTime: string,
): number {
	const targetHourKey = currentTime.slice(0, 13);
	let endIndex = -1;
	for (let i = 0; i < hourly.time.length; i += 1) {
		if (hourly.time[i].slice(0, 13) <= targetHourKey) {
			endIndex = i;
		} else {
			break;
		}
	}
	if (endIndex < 0) {
		return 0;
	}
	const startIndex = Math.max(0, endIndex - 23);
	let sum = 0;
	for (let i = startIndex; i <= endIndex; i += 1) {
		const value = hourly.precipitation[i];
		if (typeof value === "number" && Number.isFinite(value) && value > 0) {
			sum += value;
		}
	}
	return roundOneDecimal(sum);
}

export function normalizeOpenMeteoLocation(
	raw: RawOpenMeteoLocation,
): OpenMeteoCityPayload {
	const currentObservedAt = parseOpenMeteoWallClockToUtcIso(raw.current.time);
	const todayLocalDate = raw.current.time.slice(0, 10);
	const openMeteoFallen24hMm = computeRolling24hPrecipitationMm(
		raw.hourly,
		raw.current.time,
	);

	// past_days=1 prepends yesterday into daily.time; slice from today so [0] is today and [1] is tomorrow.
	const todayIndex = raw.daily.time.findIndex((date) => date >= todayLocalDate);
	const sliceStart = todayIndex >= 0 ? todayIndex : 0;
	const dailyForecast: OpenMeteoCityPayload["dailyForecast"] = [];

	for (
		let i = sliceStart;
		i < raw.daily.time.length && dailyForecast.length < 5;
		i += 1
	) {
		const date = raw.daily.time[i];
		const tempMin = raw.daily.temperature_2m_min[i];
		const tempMax = raw.daily.temperature_2m_max[i];
		if (
			!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
			typeof tempMin !== "number" ||
			typeof tempMax !== "number"
		) {
			continue;
		}
		const weatherCode = raw.daily.weather_code[i] ?? 0;
		const precipSum = raw.daily.precipitation_sum[i] ?? 0;
		const prob = raw.daily.precipitation_probability_max?.[i] ?? null;
		const gustsMax = raw.daily.wind_gusts_10m_max?.[i] ?? null;

		dailyForecast.push({
			date,
			weatherCode: clampWmoCode(weatherCode),
			tempMinC: roundOneDecimal(tempMin) === 0 ? 0 : Math.round(tempMin * 10) / 10,
			tempMaxC: roundOneDecimal(tempMax) === 0 ? 0 : Math.round(tempMax * 10) / 10,
			precipitationMm: roundOneDecimal(precipSum),
			precipitationProbabilityPct: clampPercent(prob),
			windGustsMaxKmh:
				typeof gustsMax === "number" && Number.isFinite(gustsMax)
					? roundOneDecimal(gustsMax)
					: null,
		});
	}

	const today = dailyForecast[0] ?? null;
	const tomorrow = dailyForecast[1] ?? null;
	const precipitationNow =
		raw.current.precipitation ?? raw.current.rain ?? 0;

	return openMeteoCityPayloadSchema.parse({
		current: {
			temperatureC: Math.round(raw.current.temperature_2m * 10) / 10,
			apparentTemperatureC:
				typeof raw.current.apparent_temperature === "number"
					? Math.round(raw.current.apparent_temperature * 10) / 10
					: null,
			relativeHumidityPct: clampPercent(raw.current.relative_humidity_2m),
			weatherCode: clampWmoCode(raw.current.weather_code),
			windSpeedKmh: roundOneDecimal(raw.current.wind_speed_10m),
			windGustsKmh: roundOneDecimal(raw.current.wind_gusts_10m),
			precipitationNowMm: roundOneDecimal(precipitationNow),
			observedAt: currentObservedAt,
		},
		openMeteoFallen24hMm,
		forecastTodayMm: today?.precipitationMm ?? 0,
		forecastTodayProbabilityPct: today?.precipitationProbabilityPct ?? null,
		forecastTomorrowMm: tomorrow?.precipitationMm ?? 0,
		forecastTomorrowProbabilityPct:
			tomorrow?.precipitationProbabilityPct ?? null,
		dailyForecast,
	});
}

export function buildOpenMeteoForecastUrl(): string {
	const latitudes = WEATHER_CITY_CATALOG.map((city) => city.coordinates[1]).join(
		",",
	);
	const longitudes = WEATHER_CITY_CATALOG.map(
		(city) => city.coordinates[0],
	).join(",");
	const params = new URLSearchParams({
		latitude: latitudes,
		longitude: longitudes,
		current:
			"temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,wind_gusts_10m",
		hourly: "precipitation",
		daily:
			"weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max",
		past_days: "1",
		forecast_days: "5",
		timezone: TIMEZONE_BUENOS_AIRES,
	});
	return `${OPEN_METEO_FORECAST_URL}?${params.toString()}`;
}

export function parseOpenMeteoResponse(
	json: unknown,
): Record<WeatherCityId, OpenMeteoCityPayload> {
	const locations = Array.isArray(json)
		? z.array(openMeteoLocationSchema).parse(json)
		: [openMeteoLocationSchema.parse(json)];

	if (locations.length < WEATHER_CITY_CATALOG.length) {
		throw new Error(
			`Expected ${WEATHER_CITY_CATALOG.length} Open-Meteo locations, received ${locations.length}`,
		);
	}

	const result = {} as Record<WeatherCityId, OpenMeteoCityPayload>;
	WEATHER_CITY_CATALOG.forEach((city, index) => {
		result[city.id] = normalizeOpenMeteoLocation(locations[index]);
	});
	return result;
}

export async function fetchOpenMeteoForecast(
	options: SourceClientOptions = {},
): Promise<Record<WeatherCityId, OpenMeteoCityPayload>> {
	const url = buildOpenMeteoForecastUrl();
	return fetchAndReadWithTimeout(
		url,
		options,
		{
			headers: { Accept: "application/json" },
		},
		async (response) => {
			if (!response.ok) {
				throw new Error(`Open-Meteo returned HTTP ${response.status}`);
			}
			const json: unknown = await response.json();
			return parseOpenMeteoResponse(json);
		},
	);
}
