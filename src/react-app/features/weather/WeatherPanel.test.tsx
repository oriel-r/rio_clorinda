import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { WeatherCitySnapshot } from "../../../shared/api";
import { WeatherPanel } from "./components/WeatherPanel";

const SAMPLE_CITIES: WeatherCitySnapshot[] = [
	{
		id: "clorinda",
		name: "Clorinda",
		country: "AR",
		coordinates: [-57.7185, -25.2848],
		current: {
			temperatureC: 29.2,
			apparentTemperatureC: 33,
			relativeHumidityPct: 78,
			weatherCode: 95,
			windSpeedKmh: 14,
			windGustsKmh: 58,
			precipitationNowMm: 4.5,
			observedAt: "2026-12-20T22:00:00.000Z",
		},
		rainfall: {
			fallen24hMm: 18.4,
			fallen24hSource: "open_meteo",
			fallen24hStationName: null,
			fallen24hObservedAt: null,
			forecastTodayMm: 32,
			forecastTodayProbabilityPct: 90,
			forecastTomorrowMm: 10.5,
			forecastTomorrowProbabilityPct: 60,
		},
		dailyForecast: [
			{
				date: "2026-12-20",
				weatherCode: 95,
				tempMinC: 21,
				tempMaxC: 30,
				precipitationMm: 32,
				precipitationProbabilityPct: 90,
				windGustsMaxKmh: 58,
			},
			{
				date: "2026-12-21",
				weatherCode: 61,
				tempMinC: 20,
				tempMaxC: 27,
				precipitationMm: 10.5,
				precipitationProbabilityPct: 60,
				windGustsMaxKmh: 35,
			},
			{
				date: "2026-12-22",
				weatherCode: 2,
				tempMinC: 19,
				tempMaxC: 29,
				precipitationMm: 0,
				precipitationProbabilityPct: 10,
				windGustsMaxKmh: 20,
			},
			{
				date: "2026-12-23",
				weatherCode: 1,
				tempMinC: 20,
				tempMaxC: 31,
				precipitationMm: 0,
				precipitationProbabilityPct: 5,
				windGustsMaxKmh: 18,
			},
			{
				date: "2026-12-24",
				weatherCode: 0,
				tempMinC: 21,
				tempMaxC: 33,
				precipitationMm: 0,
				precipitationProbabilityPct: 0,
				windGustsMaxKmh: 15,
			},
		],
		alerts: [
			{
				id: "smn-1",
				severity: "orange",
				origin: "official",
				agency: "smn_ar",
				title: "Alerta naranja: Tormentas fuertes",
				description: "Área afectada: FORMOSA: PILCOMAYO",
				issuedAt: "2026-12-20T20:00:00.000Z",
				startsAt: "2026-12-20T21:00:00.000Z",
				expiresAt: "2026-12-21T03:00:00.000Z",
				sourceUrl: "https://www.smn.gob.ar/alertas",
			},
		],
		syncStatus: "ok",
		lastError: null,
		fetchedAt: "2026-12-20T22:00:00.000Z",
	},
	{
		id: "asuncion",
		name: "Asunción",
		country: "PY",
		coordinates: [-57.5759, -25.2637],
		current: {
			temperatureC: 27.1,
			apparentTemperatureC: 29,
			relativeHumidityPct: 72,
			weatherCode: 2,
			windSpeedKmh: 8,
			windGustsKmh: 20,
			precipitationNowMm: 0,
			observedAt: "2026-12-20T22:00:00.000Z",
		},
		rainfall: {
			fallen24hMm: 12.4,
			fallen24hSource: "dmh_py",
			fallen24hStationName: "Centro Meteorológico Nacional",
			fallen24hObservedAt: "2026-12-20T21:50:00.000Z",
			forecastTodayMm: 2,
			forecastTodayProbabilityPct: 30,
			forecastTomorrowMm: 0,
			forecastTomorrowProbabilityPct: 10,
		},
		dailyForecast: [
			{
				date: "2026-12-20",
				weatherCode: 2,
				tempMinC: 21,
				tempMaxC: 29,
				precipitationMm: 2,
				precipitationProbabilityPct: 30,
				windGustsMaxKmh: 22,
			},
		],
		alerts: [],
		syncStatus: "ok",
		lastError: null,
		fetchedAt: "2026-12-20T22:00:00.000Z",
	},
];

describe("WeatherPanel", () => {
	it("shows compact summary and alert badge when collapsed", () => {
		render(
			<WeatherPanel
				cities={SAMPLE_CITIES}
				isLoading={false}
				isError={false}
				errorMessage={null}
				lastSuccessfulSyncAt="2026-12-20T22:00:00.000Z"
				defaultExpanded={false}
			/>,
		);

		expect(screen.getByTestId("weather-header-summary")).toHaveTextContent(
			"29°",
		);
		expect(screen.getByTestId("weather-header-summary")).toHaveTextContent(
			"32 mm",
		);
		expect(
			screen.getByTestId("weather-header-alert-badge"),
		).toBeInTheDocument();
	});

	it("switches between Clorinda and Asunción tabs and expands alert details", async () => {
		const user = userEvent.setup();
		render(
			<WeatherPanel
				cities={SAMPLE_CITIES}
				isLoading={false}
				isError={false}
				errorMessage={null}
				lastSuccessfulSyncAt="2026-12-20T22:00:00.000Z"
				defaultExpanded
			/>,
		);

		const clorindaPanel = screen.getByTestId("weather-panel-clorinda");
		expect(clorindaPanel).toBeVisible();
		expect(
			within(clorindaPanel).getByTestId("weather-rain-fallen-clorinda"),
		).toHaveTextContent("18.4 mm");
		expect(
			within(clorindaPanel).getByTestId("weather-rain-fallen-clorinda"),
		).toHaveTextContent("Estimado · Open-Meteo");

		const alertDetails = within(clorindaPanel).getByTestId(
			"weather-alert-smn-1",
		);
		expect(alertDetails).not.toHaveAttribute("open");
		await user.click(
			within(alertDetails).getByText("Alerta naranja: Tormentas fuertes"),
		);
		expect(alertDetails).toHaveAttribute("open");
		expect(
			within(alertDetails).getByText(/FORMOSA: PILCOMAYO/),
		).toBeVisible();

		await user.click(screen.getByTestId("weather-tab-asuncion"));
		const asuncionPanel = screen.getByTestId("weather-panel-asuncion");
		expect(asuncionPanel).toBeVisible();
		expect(
			within(asuncionPanel).getByTestId("weather-rain-fallen-asuncion"),
		).toHaveTextContent("Medido · DMH");
		expect(
			within(asuncionPanel).getByTestId("weather-rain-fallen-asuncion"),
		).toHaveTextContent("12.4 mm");
	});
});
