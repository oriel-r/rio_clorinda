import { describe, expect, it } from "vitest";
import { parseOpenMeteoResponse } from "./open-meteo";

function buildHourly(currentDate: string, currentHour: number) {
	const times: string[] = [];
	const precipitation: number[] = [];
	// Day -1 (2026-12-19) hours 00..23
	for (let h = 0; h < 24; h += 1) {
		times.push(`2026-12-19T${String(h).padStart(2, "0")}:00`);
		// Add 2mm on hours 20..23 (4 * 2 = 8mm)
		precipitation.push(h >= 20 ? 2 : 0.5);
	}
	// Day 0 (2026-12-20) hours 00..23
	for (let h = 0; h < 24; h += 1) {
		times.push(`${currentDate}T${String(h).padStart(2, "0")}:00`);
		// Add 1mm on hours 00..currentHour (20 * 1 = 20mm) -> rolling 24h = 28mm
		precipitation.push(h <= currentHour ? 1 : 5);
	}
	return { time: times, precipitation };
}

function buildLocation(temp: number, rainToday: number) {
	return {
		current: {
			time: "2026-12-20T19:30",
			temperature_2m: temp,
			relative_humidity_2m: 78,
			apparent_temperature: temp + 3,
			precipitation: 0.4,
			rain: 0.4,
			weather_code: 61,
			wind_speed_10m: 12.34,
			wind_gusts_10m: 28.67,
		},
		hourly: buildHourly("2026-12-20", 19),
		daily: {
			time: [
				"2026-12-19",
				"2026-12-20",
				"2026-12-21",
				"2026-12-22",
				"2026-12-23",
				"2026-12-24",
			],
			weather_code: [3, 95, 61, 2, 1, 0],
			temperature_2m_max: [31, 30.2, 27.4, 29, 31.1, 33],
			temperature_2m_min: [21, 22.1, 19.8, 18.5, 19, 20.2],
			precipitation_sum: [12, rainToday, 15.26, 0, 2.5, 0],
			precipitation_probability_max: [80, 90, 65, 10, 20, 5],
			wind_gusts_10m_max: [30, 58.2, 32, 20, 22, 18],
		},
	};
}

describe("Open-Meteo source parser", () => {
	it("parses multi-location response, computes rolling 24h rain, and slices daily from today", () => {
		const parsed = parseOpenMeteoResponse([
			buildLocation(28.4, 34.5),
			buildLocation(27.1, 12.0),
		]);

		expect(parsed.clorinda.current).toEqual({
			temperatureC: 28.4,
			apparentTemperatureC: 31.4,
			relativeHumidityPct: 78,
			weatherCode: 61,
			windSpeedKmh: 12.3,
			windGustsKmh: 28.7,
			precipitationNowMm: 0.4,
			observedAt: "2026-12-20T22:30:00.000Z",
		});
		// 4 hours from 2026-12-19 (20..23) at 2mm = 8mm + 20 hours from 2026-12-20 (00..19) at 1mm = 20mm
		expect(parsed.clorinda.openMeteoFallen24hMm).toBe(28);
		expect(parsed.clorinda.forecastTodayMm).toBe(34.5);
		expect(parsed.clorinda.forecastTodayProbabilityPct).toBe(90);
		expect(parsed.clorinda.forecastTomorrowMm).toBe(15.3);
		expect(parsed.clorinda.forecastTomorrowProbabilityPct).toBe(65);
		expect(parsed.clorinda.dailyForecast).toHaveLength(5);
		expect(parsed.clorinda.dailyForecast[0]?.date).toBe("2026-12-20");
		expect(parsed.clorinda.dailyForecast[1]?.date).toBe("2026-12-21");
		expect(parsed.clorinda.dailyForecast[4]?.date).toBe("2026-12-24");

		expect(parsed.asuncion.current.temperatureC).toBe(27.1);
		expect(parsed.asuncion.forecastTodayMm).toBe(12);
	});

	it("rejects responses missing a city", () => {
		expect(() => parseOpenMeteoResponse([buildLocation(25, 0)])).toThrow(
			/Expected 2 Open-Meteo locations/,
		);
	});
});
