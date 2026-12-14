import type { RawUnit, TimePrecision } from "../../../shared/api";

const METERS_FORMATTER = new Intl.NumberFormat("en-US", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

const CM_FORMATTER = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 1,
});

const INSTANT_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	dateStyle: "short",
	timeStyle: "short",
	timeZone: "America/Argentina/Buenos_Aires",
});

const DAY_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	dateStyle: "short",
	timeZone: "America/Argentina/Buenos_Aires",
});

export function formatMetersValue(
	value: number | null | undefined,
	fallback = "S/D",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	return METERS_FORMATTER.format(value);
}

export function formatMeters(
	value: number | null | undefined,
	fallback = "S/D",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	return `${METERS_FORMATTER.format(value)} m`;
}

export function formatSignedMeters(
	value: number | null | undefined,
	fallback = "No disponible",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	const sign = value > 0 ? "+" : value < 0 ? "-" : "";
	return `${sign}${METERS_FORMATTER.format(Math.abs(value))} m`;
}

export function formatRawReading(rawValue: number, rawUnit: RawUnit): string {
	if (!Number.isFinite(rawValue)) {
		return "S/D";
	}
	if (rawUnit === "cm") {
		return `${CM_FORMATTER.format(rawValue)} cm`;
	}
	return `${METERS_FORMATTER.format(rawValue)} m`;
}

export function formatInstant(isoUtc: string | null | undefined): string {
	if (!isoUtc) {
		return "No disponible";
	}
	const parsed = new Date(isoUtc);
	if (Number.isNaN(parsed.getTime())) {
		return isoUtc;
	}
	return INSTANT_FORMATTER.format(parsed);
}

export function formatObservationTime(
	isoUtc: string,
	precision: TimePrecision,
): string {
	const parsed = new Date(isoUtc);
	if (Number.isNaN(parsed.getTime())) {
		return isoUtc;
	}
	if (precision === "day") {
		return `${DAY_FORMATTER.format(parsed)} (precisión diaria)`;
	}
	return INSTANT_FORMATTER.format(parsed);
}
