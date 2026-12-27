import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { weatherSnapshotResponseSchema } from "../../../shared/weather";
import { createDb } from "../../platform/cloudflare/db";
import type { FetchFn } from "../hydrometry/sources/types";
import { createWeatherModule } from "./weather.module";
import {
	weatherCities,
	weatherSourceState,
	weatherSyncRuns,
} from "./weather.schema";

const BASE_NOW = new Date("2026-12-20T22:00:00.000Z");

function makeHourly(rainPerHour: number) {
	const time: string[] = [];
	const precipitation: number[] = [];
	for (const day of ["2026-12-19", "2026-12-20"]) {
		for (let h = 0; h < 24; h += 1) {
			time.push(`${day}T${String(h).padStart(2, "0")}:00`);
			precipitation.push(rainPerHour);
		}
	}
	return { time, precipitation };
}

function makeOpenMeteoLocation(opts: {
	temp: number;
	weatherCode?: number;
	gusts?: number;
	rainPerHour?: number;
	rainToday?: number;
	rainTomorrow?: number;
}) {
	return {
		current: {
			time: "2026-12-20T19:00",
			temperature_2m: opts.temp,
			relative_humidity_2m: 75,
			apparent_temperature: opts.temp + 2,
			precipitation: 0,
			rain: 0,
			weather_code: opts.weatherCode ?? 1,
			wind_speed_10m: 10,
			wind_gusts_10m: opts.gusts ?? 20,
		},
		hourly: makeHourly(opts.rainPerHour ?? 0.2),
		daily: {
			time: [
				"2026-12-19",
				"2026-12-20",
				"2026-12-21",
				"2026-12-22",
				"2026-12-23",
				"2026-12-24",
			],
			weather_code: [1, opts.weatherCode ?? 1, 2, 0, 1, 3],
			temperature_2m_max: [31, 30, 29, 30, 32, 33],
			temperature_2m_min: [20, 21, 19, 18, 20, 21],
			precipitation_sum: [5, opts.rainToday ?? 2, opts.rainTomorrow ?? 0, 0, 1, 3],
			precipitation_probability_max: [60, 40, 20, 10, 15, 30],
			wind_gusts_10m_max: [25, opts.gusts ?? 25, 22, 18, 20, 24],
		},
	};
}

function createMockFetch(config: {
	openMeteoFail?: boolean;
	openMeteoBody?: unknown;
	smnAlerts?: unknown;
	dmhAvisosHtml?: string;
	dmhGauge?: unknown;
	inaGauge?: unknown;
}): FetchFn {
	return vi.fn(async (input: RequestInfo | URL) => {
		const url = String(input);
		if (url.includes("api.open-meteo.com")) {
			if (config.openMeteoFail) {
				return new Response("upstream error", { status: 503 });
			}
			return new Response(
				JSON.stringify(
					config.openMeteoBody ?? [
						makeOpenMeteoLocation({ temp: 28.5 }),
						makeOpenMeteoLocation({ temp: 27.2 }),
					],
				),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		}
		if (url.includes("severeweather.wmo.int")) {
			return new Response(
				JSON.stringify(config.smnAlerts ?? { features: [] }),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		}
		if (url.includes("meteorologia.gov.py/avisos")) {
			return new Response(
				config.dmhAvisosHtml ?? "<html><body>No hay avisos</body></html>",
				{ status: 200, headers: { "Content-Type": "text/html" } },
			);
		}
		if (url.includes("precipitacion-automatica/data.php")) {
			return new Response(
				JSON.stringify(config.dmhGauge ?? { status: "success", data: [] }),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		}
		if (url.includes("alerta.ina.gob.ar")) {
			return new Response(
				JSON.stringify(
					config.inaGauge ?? { estacion: { nombre: "Piquete" }, observaciones: [] },
				),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		}
		return new Response("not found", { status: 404 });
	}) as unknown as FetchFn;
}

describe("weather module integration", () => {
	beforeEach(async () => {
		const db = createDb(env.DB);
		await db.delete(weatherCities);
		await db.delete(weatherSourceState);
		await db.delete(weatherSyncRuns);
	});

	it("syncs Open-Meteo, official alerts, and fresh rain gauges into D1 snapshot", async () => {
		const db = createDb(env.DB);
		const fetchFn = createMockFetch({
			openMeteoBody: [
				makeOpenMeteoLocation({ temp: 29, weatherCode: 95, rainToday: 30 }),
				makeOpenMeteoLocation({ temp: 27, weatherCode: 2, rainToday: 1 }),
			],
			smnAlerts: {
				features: [
					{
						id: "smn-1",
						properties: {
							event: "Tormentas",
							areadesc: "FORMOSA: PILCOMAYO",
							sent: "2026-12-20T12:00:00Z", // +8h -> 20:00Z
							expires: "2026-12-20T18:00:00Z", // +8h -> 2026-12-21T02:00Z
							s: 2,
						},
					},
				],
			},
			dmhGauge: {
				status: "success",
				data: [
					{
						dmh_code: "0000086217",
						station_name: "Centro Meteorológico Nacional",
						value: 12.4,
						last_observed: "2026-12-20 21:50:00",
						difference_in_hours: 0,
						tx_status: "actualizado",
					},
				],
			},
		});

		const weather = createWeatherModule({
			db,
			now: () => BASE_NOW,
			fetchFn,
		});

		const result = await weather.syncLatestData("manual");
		expect(result.status).toBe("ok");
		expect(result.succeededCount).toBe(3);

		const snapshot = await weather.getSnapshot();
		const clorinda = snapshot.cities.find((c) => c.id === "clorinda");
		const asuncion = snapshot.cities.find((c) => c.id === "asuncion");

		// Clorinda has official SMN alert -> suppresses automatic alert; INA had no fresh obs -> Open-Meteo fallback
		expect(clorinda?.alerts).toHaveLength(1);
		expect(clorinda?.alerts[0]).toMatchObject({
			origin: "official",
			agency: "smn_ar",
			severity: "yellow",
		});
		expect(clorinda?.rainfall?.fallen24hSource).toBe("open_meteo");
		expect(clorinda?.rainfall?.fallen24hMm).toBe(4.8);

		// Asunción has fresh DMH rain gauge -> uses dmh_py
		expect(asuncion?.rainfall?.fallen24hSource).toBe("dmh_py");
		expect(asuncion?.rainfall?.fallen24hMm).toBe(12.4);
		expect(asuncion?.rainfall?.fallen24hStationName).toBe(
			"Centro Meteorológico Nacional",
		);
		expect(asuncion?.alerts).toEqual([]);
	});

	it("preserves cached Open-Meteo data as stale when upstream fails", async () => {
		const db = createDb(env.DB);
		const okModule = createWeatherModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch({}),
		});
		await okModule.syncLatestData("manual");

		const failingModule = createWeatherModule({
			db,
			now: () => new Date(BASE_NOW.getTime() + 20 * 60_000),
			fetchFn: createMockFetch({ openMeteoFail: true }),
		});
		await failingModule.runScheduledSync();

		const snapshot = await failingModule.getSnapshot();
		expect(snapshot.cities[0]?.syncStatus).toBe("stale");
		expect(snapshot.cities[0]?.current?.temperatureC).toBe(28.5);
	});

	it("computes automatic storm alert when no official alert is active and serves GET /api/weather/snapshot", async () => {
		const db = createDb(env.DB);
		const weather = createWeatherModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch({
				openMeteoBody: [
					makeOpenMeteoLocation({ temp: 26, weatherCode: 95, rainToday: 42 }),
					makeOpenMeteoLocation({ temp: 27, weatherCode: 1, rainToday: 0 }),
				],
			}),
		});
		await weather.syncLatestData("manual");

		const snapshot = await weather.getSnapshot();
		const clorinda = snapshot.cities.find((c) => c.id === "clorinda");
		expect(clorinda?.alerts).toHaveLength(1);
		expect(clorinda?.alerts[0]).toMatchObject({
			origin: "automatic",
			agency: "open_meteo",
			severity: "yellow",
		});

		// Verify scheduled sync skips when sources are not yet due
		expect(await weather.runScheduledSync()).toBeNull();

		const response = await SELF.fetch("http://example.com/api/weather/snapshot");
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		const json = await response.json();
		expect(weatherSnapshotResponseSchema.safeParse(json).success).toBe(true);
	});

	it("consolidates multi-day SMN blocks at read time and transitions seamlessly", async () => {
		const db = createDb(env.DB);
		// Remember SWIC timestamps get +8h correction in smn-alerts.ts
		const multiDaySmn = {
			features: [
				{
					id: "day-after",
					properties: {
						event: "Tormentas",
						sent: "2026-12-20T04:00:00Z", // +8h -> 2026-12-20T12:00Z
						onset: "2026-12-22T04:00:00Z", // +8h -> 2026-12-22T12:00Z (>48h away)
						expires: "2026-12-22T10:00:00Z", // +8h -> 2026-12-22T18:00Z
						s: 2,
					},
				},
				{
					id: "tomorrow",
					properties: {
						event: "Tormentas",
						sent: "2026-12-20T04:00:00Z",
						onset: "2026-12-21T16:00:00Z", // +8h -> 2026-12-22T00:00Z (>24h away)
						expires: "2026-12-21T22:00:00Z", // +8h -> 2026-12-22T06:00Z
						s: 2,
					},
				},
				{
					id: "later-today",
					properties: {
						event: "Tormentas",
						sent: "2026-12-20T04:00:00Z",
						onset: "2026-12-20T19:00:00Z", // +8h -> 2026-12-21T03:00Z (+5h)
						expires: "2026-12-21T01:00:00Z", // +8h -> 2026-12-21T09:00Z
						s: 2,
					},
				},
				{
					id: "active-now",
					properties: {
						event: "Tormentas",
						sent: "2026-12-20T04:00:00Z",
						onset: "2026-12-20T12:00:00Z", // +8h -> 2026-12-20T20:00Z (active)
						expires: "2026-12-20T16:00:00Z", // +8h -> 2026-12-21T00:00Z (+2h)
						s: 2,
					},
				},
			],
		};

		let currentNow = BASE_NOW;
		const weather = createWeatherModule({
			db,
			now: () => currentNow,
			fetchFn: createMockFetch({ smnAlerts: multiDaySmn }),
		});

		await weather.syncLatestData("manual");

		// At BASE_NOW (22:00Z), only the currently active block is returned in alerts,
		// while forecastAlerts preserves all non-expired multi-day blocks for the 5-day forecast.
		const initial = await weather.getSnapshot();
		const clorindaInitial = initial.cities.find((c) => c.id === "clorinda");
		expect(clorindaInitial?.alerts.map((a) => a.id)).toEqual(["smn:active-now"]);
		expect(clorindaInitial?.forecastAlerts?.map((a) => a.id)).toEqual([
			"smn:active-now",
			"smn:later-today",
			"smn:tomorrow",
			"smn:day-after",
		]);

		// After the first block expires (00:30Z), transitions to cached next block without re-syncing
		currentNow = new Date("2026-12-21T00:30:00.000Z");
		const transitioned = await weather.getSnapshot();
		const clorindaTransitioned = transitioned.cities.find((c) => c.id === "clorinda");
		expect(clorindaTransitioned?.alerts.map((a) => a.id)).toEqual([
			"smn:later-today",
		]);
		expect(clorindaTransitioned?.forecastAlerts?.map((a) => a.id)).toEqual([
			"smn:later-today",
			"smn:tomorrow",
			"smn:day-after",
		]);
	});

	it("ignores far-future (>24h) SMN alerts when computing automatic storm alerts", async () => {
		const db = createDb(env.DB);
		const weather = createWeatherModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch({
				openMeteoBody: [
					makeOpenMeteoLocation({ temp: 26, weatherCode: 95, rainToday: 42 }),
					makeOpenMeteoLocation({ temp: 27, weatherCode: 1, rainToday: 0 }),
				],
				smnAlerts: {
					features: [
						{
							id: "future-only",
							properties: {
								event: "Tormentas",
								sent: "2026-12-20T04:00:00Z", // +8h -> 2026-12-20T12:00Z
								onset: "2026-12-21T16:00:00Z", // +8h -> 2026-12-22T00:00Z (>24h away)
								expires: "2026-12-21T22:00:00Z", // +8h -> 2026-12-22T06:00Z
								s: 2,
							},
						},
					],
				},
			}),
		});

		await weather.syncLatestData("manual");
		const snapshot = await weather.getSnapshot();
		const clorinda = snapshot.cities.find((c) => c.id === "clorinda");
		expect(clorinda?.alerts).toHaveLength(1);
		expect(clorinda?.alerts[0]).toMatchObject({
			origin: "automatic",
			agency: "open_meteo",
		});
	});

	it("prefers an upcoming higher-severity SMN alert within 24h over an active lower-severity block", async () => {
		const db = createDb(env.DB);
		const weather = createWeatherModule({
			db,
			now: () => BASE_NOW,
			fetchFn: createMockFetch({
				smnAlerts: {
					features: [
						{
							id: "yellow-now",
							properties: {
								event: "Tormentas",
								sent: "2026-12-20T04:00:00Z",
								onset: "2026-12-20T12:00:00Z", // +8h -> 20:00Z (active)
								expires: "2026-12-20T16:00:00Z", // +8h -> 2026-12-21T00:00Z
								s: 2,
							},
						},
						{
							id: "orange-soon",
							properties: {
								event: "Tormentas",
								sent: "2026-12-20T05:00:00Z",
								onset: "2026-12-20T19:00:00Z", // +8h -> 2026-12-21T03:00Z (+5h)
								expires: "2026-12-21T01:00:00Z", // +8h -> 2026-12-21T09:00Z
								s: 3,
							},
						},
					],
				},
			}),
		});

		await weather.syncLatestData("manual");
		const snapshot = await weather.getSnapshot();
		const clorinda = snapshot.cities.find((c) => c.id === "clorinda");
		expect(clorinda?.alerts.map((a) => a.id)).toEqual(["smn:orange-soon"]);
		expect(clorinda?.alerts[0]?.severity).toBe("orange");
	});
});
