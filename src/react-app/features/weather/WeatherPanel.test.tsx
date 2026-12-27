import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { WeatherCitySnapshot } from "../../../shared/api";
import { WeatherCitiesContent, WeatherPanel } from "./components/WeatherPanel";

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
		expect(alertDetails).toHaveTextContent("20 dic, 18:00 – 21 dic, 00:00");
		await user.click(
			within(alertDetails).getByText("Alerta naranja: Tormentas fuertes"),
		);
		expect(alertDetails).toHaveAttribute("open");
		expect(
			within(alertDetails).getByText(/FORMOSA: PILCOMAYO/),
		).toBeVisible();

		expect(clorindaPanel).toHaveTextContent("Sensación 33°");
		expect(clorindaPanel).toHaveTextContent("Humedad 78%");

		const forecastAlertDay = within(clorindaPanel).getByTestId(
			"weather-forecast-day-alert-2026-12-20",
		);
		expect(forecastAlertDay).not.toHaveAttribute("open");
		await user.click(within(forecastAlertDay).getByText("Hoy"));
		expect(forecastAlertDay).toHaveAttribute("open");
		expect(
			within(forecastAlertDay).getByText("Alerta naranja: Tormentas fuertes"),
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

	it("shows active alerts in top banner, keeps upcoming-only alerts in forecast rows, and hides far-future tab dots", async () => {
		const user = userEvent.setup();
		const nowMs = Date.now();
		const iso = (offsetHours: number) =>
			new Date(nowMs + offsetHours * 3_600_000).toISOString();
		const localDate = (offsetDays: number) =>
			new Intl.DateTimeFormat("en-CA", {
				timeZone: "America/Argentina/Buenos_Aires",
				year: "numeric",
				month: "2-digit",
				day: "2-digit",
			}).format(new Date(nowMs + offsetDays * 86_400_000));

		const todayIso = localDate(0);
		const tomorrowIso = localDate(1);
		const dayAfterIso = localDate(2);

		const clorindaUpcoming = {
			id: "smn-upcoming-today",
			severity: "orange" as const,
			origin: "official" as const,
			agency: "smn_ar" as const,
			title: "Alerta naranja: Tormentas",
			description: "Tormentas fuertes previstas.",
			issuedAt: iso(-1),
			startsAt: iso(2),
			expiresAt: iso(6),
			sourceUrl: "https://www.smn.gob.ar/alertas",
		};
		const clorindaFarFuture1 = {
			id: "smn-day2-a",
			severity: "yellow" as const,
			origin: "official" as const,
			agency: "smn_ar" as const,
			title: "Alerta amarilla: Tormentas",
			description: "Aviso oficial SMN.",
			issuedAt: iso(-1),
			startsAt: iso(48),
			expiresAt: iso(52),
			sourceUrl: "https://www.smn.gob.ar/alertas",
		};
		const clorindaFarFuture2 = {
			id: "smn-day2-b",
			severity: "yellow" as const,
			origin: "official" as const,
			agency: "smn_ar" as const,
			title: "Alerta amarilla: Tormentas",
			description: "Aviso oficial SMN.",
			issuedAt: iso(-1),
			startsAt: iso(52),
			expiresAt: iso(56),
			sourceUrl: "https://www.smn.gob.ar/alertas",
		};
		const asuncionFarFuture = {
			id: "dmh-day2",
			severity: "yellow" as const,
			origin: "official" as const,
			agency: "dmh_py" as const,
			title: "Tormentas eléctricas",
			description: "Central y Asunción.",
			issuedAt: iso(-1),
			startsAt: iso(48),
			expiresAt: iso(54),
			sourceUrl: "https://www.meteorologia.gov.py/avisos/",
		};

		const cities: WeatherCitySnapshot[] = [
			{
				...SAMPLE_CITIES[0]!,
				dailyForecast: [
					{ ...SAMPLE_CITIES[0]!.dailyForecast[0]!, date: todayIso },
					{ ...SAMPLE_CITIES[0]!.dailyForecast[1]!, date: tomorrowIso },
					{ ...SAMPLE_CITIES[0]!.dailyForecast[2]!, date: dayAfterIso },
				],
				alerts: [clorindaUpcoming],
				forecastAlerts: [
					clorindaUpcoming,
					clorindaFarFuture1,
					clorindaFarFuture2,
				],
			},
			{
				...SAMPLE_CITIES[1]!,
				dailyForecast: [
					{ ...SAMPLE_CITIES[1]!.dailyForecast[0]!, date: todayIso },
					{ ...SAMPLE_CITIES[1]!.dailyForecast[1]!, date: tomorrowIso },
					{ ...SAMPLE_CITIES[1]!.dailyForecast[2]!, date: dayAfterIso },
				],
				alerts: [],
				forecastAlerts: [asuncionFarFuture],
			},
		];

		render(
			<WeatherPanel
				cities={cities}
				isLoading={false}
				isError={false}
				errorMessage={null}
				lastSuccessfulSyncAt={iso(-0.1)}
				defaultExpanded
			/>,
		);

		const clorindaPanel = screen.getByTestId("weather-panel-clorinda");
		// Upcoming-only alert does NOT appear as a top banner, but STILL shows the tab dot
		expect(
			within(clorindaPanel).queryByTestId("weather-alert-smn-upcoming-today"),
		).not.toBeInTheDocument();
		expect(
			within(screen.getByTestId("weather-tab-clorinda")).getByLabelText(
				"Alerta Naranja",
			),
		).toBeInTheDocument();

		// Asunción only has a >24h alert in forecastAlerts -> NO tab dot
		expect(
			within(screen.getByTestId("weather-tab-asuncion")).queryByLabelText(
				/Alerta/,
			),
		).not.toBeInTheDocument();

		// Expanding today's forecast row reveals the upcoming alert as "Prevista"
		const todayRow = within(clorindaPanel).getByTestId(
			`weather-forecast-day-alert-${todayIso}`,
		);
		await user.click(within(todayRow).getByText("Hoy"));
		expect(within(todayRow).getByText(/Prevista:/)).toBeVisible();

		// Expanding day +2 reveals both far-future blocks grouped under 1 phenomenon heading
		const dayAfterRow = within(clorindaPanel).getByTestId(
			`weather-forecast-day-alert-${dayAfterIso}`,
		);
		const dayAfterSummary = dayAfterRow.querySelector("summary");
		expect(dayAfterSummary).not.toBeNull();
		await user.click(dayAfterSummary!);
		expect(
			within(dayAfterRow).getAllByText("Alerta amarilla: Tormentas"),
		).toHaveLength(1);
		expect(within(dayAfterRow).getAllByText(/Prevista:/)).toHaveLength(2);
	});

	it("collapses 5-day forecast behind a toggle in compact mobile mode and scrolls into view on expand", async () => {
		const user = userEvent.setup();
		const scrollIntoViewMock = vi.fn();
		const originalScrollIntoView = Element.prototype.scrollIntoView;
		Element.prototype.scrollIntoView = scrollIntoViewMock;

		try {
			render(
				<WeatherCitiesContent
					cities={SAMPLE_CITIES}
					isLoading={false}
					isError={false}
					errorMessage={null}
					lastSuccessfulSyncAt="2026-12-20T22:00:00.000Z"
					compact
				/>,
			);

			const clorindaPanel = screen.getByTestId("weather-panel-clorinda");
			const toggle = within(clorindaPanel).getByTestId(
				"weather-extended-forecast-toggle-clorinda",
			);
			expect(toggle).toHaveAttribute("aria-expanded", "false");
			expect(toggle).toHaveTextContent("Pronóstico extendido");
			expect(toggle).toHaveTextContent("1 día con alerta");
			expect(
				within(clorindaPanel).queryByTestId(
					"weather-extended-forecast-panel-clorinda",
				),
			).not.toBeInTheDocument();

			await user.click(toggle);
			expect(toggle).toHaveAttribute("aria-expanded", "true");
			expect(toggle).toHaveTextContent("Ocultar pronóstico extendido");
			await waitFor(() => {
				const collapsiblePanel = within(clorindaPanel).getByTestId(
					"weather-extended-forecast-panel-clorinda",
				);
				expect(collapsiblePanel).toHaveAttribute("data-state", "open");
				expect(collapsiblePanel).toHaveAttribute("aria-hidden", "false");
				expect(collapsiblePanel).not.toHaveAttribute("inert");
			});
			expect(
				within(clorindaPanel).getByLabelText(
					"Pronóstico de 5 días para Clorinda",
				),
			).toBeVisible();
			await waitFor(() => {
				expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
			});

			await user.click(toggle);
			expect(toggle).toHaveAttribute("aria-expanded", "false");
			await waitFor(() => {
				expect(
					within(clorindaPanel).queryByTestId(
						"weather-extended-forecast-panel-clorinda",
					),
				).not.toBeInTheDocument();
			});
		} finally {
			Element.prototype.scrollIntoView = originalScrollIntoView;
		}
	});
});
