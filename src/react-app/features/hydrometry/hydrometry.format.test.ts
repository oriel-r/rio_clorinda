import { describe, expect, it } from "vitest";
import {
	formatInstant,
	formatMeters,
	formatMetersValue,
	formatObservationShort,
	formatObservationTime,
	formatRawReading,
	formatRelativeTime,
	formatSignedMeters,
} from "@/features/hydrometry/hydrometry.format";

describe("hydrometry.format", () => {
	it("normalizes -0 to +0 across all numeric formatters", () => {
		expect(formatMetersValue(-0)).toBe("0.00");
		expect(formatMeters(-0)).toBe("0.00 m");
		expect(formatSignedMeters(-0)).toBe("0.00 m");
		expect(formatRawReading(-0, "cm")).toBe("0 cm");
		expect(formatRawReading(-0, "m")).toBe("0.00 m");
	});

	it("handles null, undefined, and non-finite inputs with fallbacks", () => {
		expect(formatMetersValue(null)).toBe("S/D");
		expect(formatMetersValue(undefined, "—")).toBe("—");
		expect(formatMetersValue(Number.NaN)).toBe("S/D");
		expect(formatMetersValue(Number.POSITIVE_INFINITY)).toBe("S/D");

		expect(formatMeters(null)).toBe("S/D");
		expect(formatMeters(Number.NaN, "—")).toBe("—");

		expect(formatSignedMeters(null)).toBe("No disponible");
		expect(formatSignedMeters(Number.NEGATIVE_INFINITY, "—")).toBe("—");

		expect(formatRawReading(Number.NaN, "m")).toBe("S/D");
		expect(formatRawReading(Number.POSITIVE_INFINITY, "cm")).toBe("S/D");
	});

	it("formats signed meters, raw units, and timestamps including invalid timestamp fallbacks", () => {
		expect(formatSignedMeters(0)).toBe("0.00 m");
		expect(formatSignedMeters(1.25)).toBe("+1.25 m");
		expect(formatSignedMeters(-0.3)).toBe("-0.30 m");

		expect(formatRawReading(686, "cm")).toBe("686 cm");
		expect(formatRawReading(7.2, "m")).toBe("7.20 m");

		expect(formatInstant(null)).toBe("No disponible");
		expect(formatInstant(undefined)).toBe("No disponible");
		expect(formatInstant("")).toBe("No disponible");
		expect(formatInstant("not-a-date")).toBe("not-a-date");
		expect(formatInstant("2026-12-13T18:00:00.000Z")).toMatch(/13\/12/);

		expect(formatObservationTime("invalid-ts", "instant")).toBe("invalid-ts");
		expect(formatObservationTime("2026-12-13T12:00:00.000Z", "day")).toContain(
			"(precisión diaria)",
		);
		expect(
			formatObservationTime("2026-12-13T18:00:00.000Z", "instant"),
		).not.toContain("(precisión diaria)");
	});

	it("formats relative observation and sync ages", () => {
		const now = Date.parse("2026-12-13T19:00:00.000Z");
		expect(formatRelativeTime("2026-12-13T18:59:40.000Z", now)).toBe(
			"hace instantes",
		);
		expect(formatRelativeTime("2026-12-13T18:35:00.000Z", now)).toBe(
			"hace 25 min",
		);
		expect(formatRelativeTime("2026-12-13T15:00:00.000Z", now)).toBe(
			"hace 4 h",
		);
		expect(formatRelativeTime("2026-12-11T19:00:00.000Z", now)).toBe(
			"hace 2 d",
		);
		expect(formatRelativeTime("2026-12-13T19:05:00.000Z", now)).toBe(
			"en 5 min",
		);
		expect(formatRelativeTime(null, now)).toBe("S/D");
		expect(formatRelativeTime("invalid-ts", now)).toBe("invalid-ts");
	});

	it("formats short observation dates for level cards", () => {
		expect(formatObservationShort("2026-12-13T12:00:00.000Z")).toMatch(
			/13 dic · 09:00/,
		);
		expect(formatObservationShort("2026-12-13T12:00:00.000Z", "day")).toMatch(
			/^13 dic$/,
		);
		expect(formatObservationShort(null)).toBe("S/D");
		expect(formatObservationShort("invalid-ts")).toBe("invalid-ts");
	});
});
