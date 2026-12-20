import { describe, expect, it } from "vitest";
import {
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

	it("formats alert validity windows", () => {
		expect(formatAlertWindow(null, null)).toBeNull();
		expect(formatAlertWindow(null, "2026-12-21T02:00:00.000Z")).toContain(
			"Vigente hasta",
		);
		expect(
			formatAlertWindow(
				"2026-12-20T20:00:00.000Z",
				"2026-12-21T02:00:00.000Z",
			),
		).toContain("Vigente:");
	});
});
