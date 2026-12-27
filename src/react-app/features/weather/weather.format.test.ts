import { describe, expect, it } from "vitest";
import {
	formatAlertDayWindow,
	formatAlertSummaryTiming,
	formatAlertWindow,
	formatForecastDayLabel,
	formatMm,
	formatProbabilityPct,
	formatTempC,
	formatWindKmh,
} from "./weather.format";

describe("weather formatters", () => {
	it("formats temperature, rainfall, wind, and probability", () => {
		expect(formatTempC(28.6)).toBe("29°");
		expect(formatTempC(-0)).toBe("0°");
		expect(formatTempC(null)).toBe("—");

		expect(formatMm(0)).toBe("0 mm");
		expect(formatMm(14.5)).toBe("14.5 mm");
		expect(formatMm(14.04)).toBe("14 mm");
		expect(formatMm(undefined)).toBe("S/D");

		expect(formatWindKmh(55.4)).toBe("55 km/h");
		expect(formatWindKmh(null)).toBe("S/D");

		expect(formatProbabilityPct(80.2)).toBe("80%");
		expect(formatProbabilityPct(null)).toBeNull();
	});

	it("formats daily forecast labels in Spanish", () => {
		expect(formatForecastDayLabel("2026-12-20", 0)).toBe("Hoy");
		expect(formatForecastDayLabel("2026-12-21", 1)).toBe("Mañana");
		expect(formatForecastDayLabel("2026-12-22", 2)).toMatch(/22/);
	});

	it("formats alert validity windows for active and upcoming alerts", () => {
		const nowMs = Date.parse("2026-12-20T22:00:00.000Z");
		expect(formatAlertWindow(null, null, nowMs)).toBeNull();
		expect(
			formatAlertWindow(null, "2026-12-21T02:00:00.000Z", nowMs),
		).toContain("Vigente hasta");
		expect(
			formatAlertWindow(
				"2026-12-20T20:00:00.000Z",
				"2026-12-21T02:00:00.000Z",
				nowMs,
			),
		).toContain("Vigente:");
		expect(
			formatAlertWindow(
				"2026-12-21T00:00:00.000Z",
				"2026-12-21T06:00:00.000Z",
				nowMs,
			),
		).toContain("Prevista:");
		expect(
			formatAlertWindow("2026-12-21T00:00:00.000Z", null, nowMs),
		).toContain("Prevista desde");
		expect(
			formatAlertWindow("2026-12-20T20:00:00.000Z", null, nowMs),
		).toContain("Desde ");
	});

	it("formats compact summary timing and per-day alert windows", () => {
		const nowMs = Date.parse("2026-12-27T17:00:00.000Z"); // 27 dic 14:00 AR
		expect(
			formatAlertSummaryTiming(
				"2026-12-27T15:45:00.000Z", // 27 dic 12:45
				"2026-12-27T20:45:00.000Z", // 27 dic 17:45
				nowMs,
			),
		).toBe("Hoy · 12:45 – 17:45");
		expect(
			formatAlertSummaryTiming(
				"2026-12-27T18:00:00.000Z", // 27 dic 15:00
				"2026-12-28T05:59:00.000Z", // 28 dic 02:59
				nowMs,
			),
		).toContain("Hoy · 15:00 –");
		expect(
			formatAlertSummaryTiming(null, "2026-12-27T20:45:00.000Z", nowMs),
		).toBe("Hoy · hasta 17:45");

		expect(
			formatAlertDayWindow(
				"2026-12-27T15:45:00.000Z",
				"2026-12-27T20:45:00.000Z",
				"2026-12-27",
				nowMs,
			),
		).toBe("Vigente: 12:45 – 17:45");
		expect(
			formatAlertDayWindow(
				"2026-12-27T20:45:00.000Z",
				"2026-12-28T01:45:00.000Z",
				"2026-12-27",
				nowMs,
			),
		).toBe("Prevista: 17:45 – 22:45");
		expect(
			formatAlertDayWindow(
				"2026-12-28T18:00:00.000Z",
				"2026-12-29T05:59:00.000Z",
				"2026-12-28",
				nowMs,
			),
		).toContain("Prevista:");
	});
});
