import { describe, expect, it } from "vitest";
import {
	computeAutomaticStormAlert,
	getHighestAlertSeverity,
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

	it("sorts alerts by severity and resolves the highest severity", () => {
		const alerts: WeatherAlert[] = [
			{
				id: "y",
				severity: "yellow",
				origin: "official",
				agency: "smn_ar",
				title: "Amarilla",
				description: null,
				issuedAt: null,
				startsAt: null,
				expiresAt: null,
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
		expect(sortWeatherAlertsBySeverity(alerts).map((a) => a.id)).toEqual([
			"r",
			"o",
			"y",
		]);
		expect(getHighestAlertSeverity(alerts)).toBe("red");
		expect(getHighestAlertSeverity([])).toBeNull();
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
