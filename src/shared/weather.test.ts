import { describe, expect, it } from "vitest";
import {
	computeAutomaticStormAlert,
	getHighestAlertSeverity,
	groupWeatherAlertsByForecastDay,
	selectActiveWeatherAlerts,
	selectRelevantWeatherAlerts,
	sortWeatherAlertsBySeverity,
	WEATHER_CITY_CATALOG,
	weatherSnapshotResponseSchema,
	type WeatherAlert,
	type WeatherCurrent,
	type WeatherDailyForecast,
	type WeatherRainfall,
} from "./weather";

function makeCurrent(overrides: Partial<WeatherCurrent> = {}): WeatherCurrent {
	return {
		temperatureC: 27.5,
		apparentTemperatureC: 30,
		relativeHumidityPct: 70,
		weatherCode: 1,
		windSpeedKmh: 10,
		windGustsKmh: 20,
		precipitationNowMm: 0,
		observedAt: "2026-12-20T22:00:00.000Z",
		...overrides,
	};
}

function makeRainfall(
	overrides: Partial<WeatherRainfall> = {},
): WeatherRainfall {
	return {
		fallen24hMm: 0,
		fallen24hSource: "open_meteo",
		fallen24hStationName: null,
		fallen24hObservedAt: null,
		forecastTodayMm: 0,
		forecastTodayProbabilityPct: 10,
		forecastTomorrowMm: 0,
		forecastTomorrowProbabilityPct: 10,
		...overrides,
	};
}

function makeDay(
	overrides: Partial<WeatherDailyForecast> = {},
): WeatherDailyForecast {
	return {
		date: "2026-12-20",
		weatherCode: 1,
		tempMinC: 20,
		tempMaxC: 32,
		precipitationMm: 0,
		precipitationProbabilityPct: 10,
		windGustsMaxKmh: 25,
		...overrides,
	};
}

describe("weather shared contracts", () => {
	it("exposes Clorinda and Asunción in the city catalog", () => {
		expect(WEATHER_CITY_CATALOG.map((city) => city.id)).toEqual([
			"clorinda",
			"asuncion",
		]);
		expect(WEATHER_CITY_CATALOG[0]?.country).toBe("AR");
		expect(WEATHER_CITY_CATALOG[1]?.country).toBe("PY");
	});

	it("returns null automatic alert under calm conditions", () => {
		expect(
			computeAutomaticStormAlert({
				cityId: "clorinda",
				current: makeCurrent(),
				rainfall: makeRainfall({ fallen24hMm: 10, forecastTodayMm: 24.9 }),
				dailyForecast: [makeDay({ windGustsMaxKmh: 54.9 })],
				officialAlerts: [],
			}),
		).toBeNull();
	});

	it("suppresses automatic alerts when an official alert is active", () => {
		const official: WeatherAlert = {
			id: "smn-1",
			severity: "yellow",
			origin: "official",
			agency: "smn_ar",
			title: "Tormentas",
			description: null,
			issuedAt: null,
			startsAt: null,
			expiresAt: "2026-12-21T03:00:00.000Z",
			sourceUrl: "https://www.smn.gob.ar/alertas",
		};
		expect(
			computeAutomaticStormAlert({
				cityId: "clorinda",
				current: makeCurrent({ weatherCode: 95, windGustsKmh: 90 }),
				rainfall: makeRainfall({ forecastTodayMm: 70 }),
				dailyForecast: [makeDay({ weatherCode: 95 })],
				officialAlerts: [official],
			}),
		).toBeNull();
	});

	it("computes yellow automatic alert for thunderstorm, >=25mm rain, or >=55km/h gusts", () => {
		const stormAlert = computeAutomaticStormAlert({
			cityId: "clorinda",
			current: makeCurrent({ weatherCode: 95 }),
			rainfall: makeRainfall({ forecastTodayMm: 28.5 }),
			dailyForecast: [makeDay({ weatherCode: 95 })],
			officialAlerts: [],
		});
		expect(stormAlert).toMatchObject({
			severity: "yellow",
			origin: "automatic",
			agency: "open_meteo",
			title: "Tormenta eléctrica prevista",
		});
		expect(stormAlert?.description).toContain("28.5 mm previstos hoy");

		const rainAlert = computeAutomaticStormAlert({
			cityId: "asuncion",
			current: makeCurrent(),
			rainfall: makeRainfall({ fallen24hMm: 30 }),
			dailyForecast: [makeDay()],
			officialAlerts: [],
		});
		expect(rainAlert).toMatchObject({
			severity: "yellow",
			title: "Lluvias fuertes",
		});
		expect(rainAlert?.description).toContain("30 mm caídos en 24 h");

		const windAlert = computeAutomaticStormAlert({
			cityId: "clorinda",
			current: makeCurrent(),
			rainfall: makeRainfall(),
			dailyForecast: [makeDay({ windGustsMaxKmh: 60 })],
			officialAlerts: [],
		});
		expect(windAlert).toMatchObject({
			severity: "yellow",
			title: "Ráfagas fuertes",
		});
		expect(windAlert?.description).toContain("60 km/h");
	});

	it("escalates automatic alert to orange for >=60mm rain or >=80km/h gusts", () => {
		expect(
			computeAutomaticStormAlert({
				cityId: "clorinda",
				current: makeCurrent(),
				rainfall: makeRainfall({ forecastTomorrowMm: 60 }),
				dailyForecast: [makeDay()],
				officialAlerts: [],
			})?.severity,
		).toBe("orange");

		expect(
			computeAutomaticStormAlert({
				cityId: "clorinda",
				current: makeCurrent({ windGustsKmh: 82 }),
				rainfall: makeRainfall(),
				dailyForecast: [makeDay()],
				officialAlerts: [],
			})?.severity,
		).toBe("orange");
	});

	it("selects at most one alert per phenomenon within 24h and applies priority rules", () => {
		const nowMs = Date.parse("2026-12-27T17:00:00.000Z");
		const makeAlert = (overrides: Partial<WeatherAlert> & { id: string }): WeatherAlert => ({
			severity: "yellow",
			origin: "official",
			agency: "smn_ar",
			title: "Alerta amarilla: Tormentas",
			description: null,
			issuedAt: "2026-12-27T10:00:00.000Z",
			startsAt: "2026-12-27T12:00:00.000Z",
			expiresAt: "2026-12-27T18:00:00.000Z",
			sourceUrl: "https://www.smn.gob.ar/alertas",
			...overrides,
		});

		const alerts: WeatherAlert[] = [
			makeAlert({
				id: "expired",
				expiresAt: "2026-12-27T17:00:00.000Z",
			}),
			makeAlert({
				id: "far-future",
				startsAt: "2026-12-28T17:00:01.000Z",
				expiresAt: "2026-12-28T23:00:00.000Z",
			}),
			makeAlert({
				id: "storm-active-old",
				issuedAt: "2026-12-27T09:00:00.000Z",
				startsAt: "2026-12-27T12:00:00.000Z",
				expiresAt: "2026-12-27T19:00:00.000Z",
			}),
			makeAlert({
				id: "storm-active-new",
				issuedAt: "2026-12-27T11:00:00.000Z",
				startsAt: "2026-12-27T13:00:00.000Z",
				expiresAt: "2026-12-27T20:00:00.000Z",
			}),
			makeAlert({
				id: "storm-upcoming",
				startsAt: "2026-12-28T02:00:00.000Z",
				expiresAt: "2026-12-28T08:00:00.000Z",
			}),
			makeAlert({
				id: "wind-later",
				title: "Alerta amarilla: Viento",
				startsAt: "2026-12-28T06:00:00.000Z",
				expiresAt: "2026-12-28T12:00:00.000Z",
			}),
			makeAlert({
				id: "wind-sooner",
				title: "Alerta amarilla: Viento",
				startsAt: "2026-12-27T20:00:00.000Z",
				expiresAt: "2026-12-28T02:00:00.000Z",
			}),
			makeAlert({
				id: "auto-active",
				origin: "automatic",
				agency: "open_meteo",
				title: "Lluvias fuertes",
				startsAt: null,
				expiresAt: null,
			}),
		];

		expect(selectRelevantWeatherAlerts(alerts, nowMs).map((a) => a.id)).toEqual([
			"storm-active-new",
			"auto-active",
			"wind-sooner",
		]);

		const escalated = selectRelevantWeatherAlerts(
			[
				makeAlert({
					id: "yellow-active",
					severity: "yellow",
					title: "Alerta amarilla: Tormentas",
					startsAt: "2026-12-27T12:00:00.000Z",
					expiresAt: "2026-12-27T19:00:00.000Z",
				}),
				makeAlert({
					id: "orange-upcoming",
					severity: "orange",
					title: "Alerta naranja: Tormentas",
					startsAt: "2026-12-27T21:00:00.000Z",
					expiresAt: "2026-12-28T03:00:00.000Z",
				}),
			],
			nowMs,
		);
		expect(escalated.map((a) => a.id)).toEqual(["orange-upcoming"]);
	});

	it("sorts alerts by severity, active before upcoming, and soonest upcoming first", () => {
		const nowMs = Date.parse("2026-12-27T17:00:00.000Z");
		const alerts: WeatherAlert[] = [
			{
				id: "upcoming-late",
				severity: "yellow",
				origin: "official",
				agency: "smn_ar",
				title: "Alerta amarilla: Tormentas",
				description: null,
				issuedAt: "2026-12-27T10:00:00.000Z",
				startsAt: "2026-12-28T12:00:00.000Z",
				expiresAt: "2026-12-28T18:00:00.000Z",
				sourceUrl: null,
			},
			{
				id: "upcoming-soon",
				severity: "yellow",
				origin: "official",
				agency: "smn_ar",
				title: "Alerta amarilla: Viento",
				description: null,
				issuedAt: "2026-12-27T10:00:00.000Z",
				startsAt: "2026-12-27T20:00:00.000Z",
				expiresAt: "2026-12-28T02:00:00.000Z",
				sourceUrl: null,
			},
			{
				id: "active-yellow",
				severity: "yellow",
				origin: "official",
				agency: "smn_ar",
				title: "Alerta amarilla: Lluvias",
				description: null,
				issuedAt: "2026-12-27T10:00:00.000Z",
				startsAt: "2026-12-27T15:00:00.000Z",
				expiresAt: "2026-12-27T21:00:00.000Z",
				sourceUrl: null,
			},
			{
				id: "r",
				severity: "red",
				origin: "official",
				agency: "smn_ar",
				title: "Roja",
				description: null,
				issuedAt: null,
				startsAt: null,
				expiresAt: null,
				sourceUrl: null,
			},
			{
				id: "o",
				severity: "orange",
				origin: "official",
				agency: "dmh_py",
				title: "Naranja",
				description: null,
				issuedAt: null,
				startsAt: null,
				expiresAt: null,
				sourceUrl: null,
			},
		];
		expect(sortWeatherAlertsBySeverity(alerts, nowMs).map((a) => a.id)).toEqual([
			"r",
			"o",
			"active-yellow",
			"upcoming-soon",
			"upcoming-late",
		]);
		expect(getHighestAlertSeverity(alerts)).toBe("red");
		expect(getHighestAlertSeverity([])).toBeNull();
	});

	it("selects only currently started alerts and groups multi-day alerts by local forecast day", () => {
		const nowMs = Date.parse("2026-12-27T17:00:00.000Z"); // 2026-12-27 14:00 AR
		const forecastDates = ["2026-12-27", "2026-12-28", "2026-12-29"];
		const makeAlert = (
			overrides: Partial<WeatherAlert> & { id: string },
		): WeatherAlert => ({
			severity: "yellow",
			origin: "official",
			agency: "smn_ar",
			title: "Alerta amarilla: Tormentas",
			description: null,
			issuedAt: "2026-12-27T12:00:00.000Z",
			startsAt: "2026-12-27T15:00:00.000Z",
			expiresAt: "2026-12-27T20:00:00.000Z",
			sourceUrl: "https://www.smn.gob.ar/alertas",
			...overrides,
		});

		const alerts: WeatherAlert[] = [
			makeAlert({
				id: "today-active",
				startsAt: "2026-12-27T15:00:00.000Z", // 27 dic 12:00
				expiresAt: "2026-12-27T20:00:00.000Z", // 27 dic 17:00
			}),
			makeAlert({
				id: "today-later-to-midnight",
				startsAt: "2026-12-27T21:00:00.000Z", // 27 dic 18:00
				expiresAt: "2026-12-28T03:00:00.000Z", // 28 dic 00:00 exact (should NOT bleed into 28)
			}),
			makeAlert({
				id: "overnight-28-29",
				severity: "orange",
				title: "Alerta naranja: Tormentas",
				startsAt: "2026-12-28T18:00:00.000Z", // 28 dic 15:00
				expiresAt: "2026-12-29T05:59:00.000Z", // 29 dic 02:59
			}),
			makeAlert({
				id: "auto-today",
				origin: "automatic",
				agency: "open_meteo",
				title: "Lluvias fuertes",
				issuedAt: "2026-12-27T11:00:00.000Z",
				startsAt: null,
				expiresAt: null,
			}),
		];

		expect(selectActiveWeatherAlerts(alerts, nowMs).map((a) => a.id)).toEqual([
			"today-active",
			"auto-today",
		]);

		const grouped = groupWeatherAlertsByForecastDay(
			alerts,
			forecastDates,
			"America/Argentina/Buenos_Aires",
			nowMs,
		);

		const day27 = grouped.get("2026-12-27") ?? [];
		expect(day27.map((g) => g.title)).toEqual([
			"Alerta amarilla: Tormentas",
			"Lluvias fuertes",
		]);
		expect(day27[0]?.alerts.map((a) => a.id)).toEqual([
			"today-active",
			"today-later-to-midnight",
		]);

		const day28 = grouped.get("2026-12-28") ?? [];
		expect(day28).toHaveLength(1);
		expect(day28[0]?.severity).toBe("orange");
		expect(day28[0]?.alerts.map((a) => a.id)).toEqual(["overnight-28-29"]);

		const day29 = grouped.get("2026-12-29") ?? [];
		expect(day29).toHaveLength(1);
		expect(day29[0]?.alerts.map((a) => a.id)).toEqual(["overnight-28-29"]);
	});

	it("rejects duplicate city ids in weather snapshot response", () => {
		const city = {
			id: "clorinda",
			name: "Clorinda",
			country: "AR",
			coordinates: [-57.7185, -25.2848],
			current: null,
			rainfall: null,
			dailyForecast: [],
			alerts: [],
			syncStatus: "pending",
			lastError: null,
			fetchedAt: null,
		};
		expect(
			weatherSnapshotResponseSchema.safeParse({
				generatedAt: "2026-12-20T22:00:00.000Z",
				lastSyncAt: null,
				lastSuccessfulSyncAt: null,
				cities: [city, city],
			}).success,
		).toBe(false);
	});
});
