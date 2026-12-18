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

const SHORT_DAY_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	day: "numeric",
	month: "short",
	timeZone: "America/Argentina/Buenos_Aires",
});

const SHORT_TIME_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
	timeZone: "America/Argentina/Buenos_Aires",
});

const PEAK_MONTH_YEAR_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	month: "short",
	year: "numeric",
	timeZone: "America/Argentina/Buenos_Aires",
});

function normalizeZero(value: number): number {
	return Object.is(value, -0) ? 0 : value;
}

export function formatMetersValue(
	value: number | null | undefined,
	fallback = "S/D",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	return METERS_FORMATTER.format(normalizeZero(value));
}

export function formatMeters(
	value: number | null | undefined,
	fallback = "S/D",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	return `${METERS_FORMATTER.format(normalizeZero(value))} m`;
}

export function formatSignedMeters(
	value: number | null | undefined,
	fallback = "No disponible",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	const normalized = normalizeZero(value);
	const sign = normalized > 0 ? "+" : normalized < 0 ? "-" : "";
	return `${sign}${METERS_FORMATTER.format(Math.abs(normalized))} m`;
}

export function normalizeDeltaPeriodHours(
	periodHours: number | null | undefined,
): number {
	if (
		typeof periodHours === "number" &&
		Number.isInteger(periodHours) &&
		periodHours > 0
	) {
		return periodHours;
	}
	return 24;
}

export function formatDeltaPeriodSuffix(
	periodHours: number | null | undefined,
): string {
	const hours = normalizeDeltaPeriodHours(periodHours);
	return hours === 24 ? "en 24 h" : `cada ${hours} h`;
}

export function formatDeltaPeriodPrefix(
	periodHours: number | null | undefined,
): string {
	const hours = normalizeDeltaPeriodHours(periodHours);
	return hours === 24 ? "Desde ayer" : `En las últimas ${hours} h`;
}

export function formatRawReading(rawValue: number, rawUnit: RawUnit): string {
	if (!Number.isFinite(rawValue)) {
		return "S/D";
	}
	const normalized = normalizeZero(rawValue);
	if (rawUnit === "cm") {
		return `${CM_FORMATTER.format(normalized)} cm`;
	}
	return `${METERS_FORMATTER.format(normalized)} m`;
}

export function formatRelativeTime(
	isoUtc: string | null | undefined,
	nowMs: number = Date.now(),
	fallback = "S/D",
): string {
	if (!isoUtc) {
		return fallback;
	}
	const parsed = new Date(isoUtc);
	const parsedMs = parsed.getTime();
	if (Number.isNaN(parsedMs)) {
		return isoUtc;
	}
	if (!Number.isFinite(nowMs)) {
		return fallback;
	}
	const diffMs = nowMs - parsedMs;
	const future = diffMs < 0;
	const absMs = Math.abs(diffMs);
	if (absMs < 60_000) {
		return future ? "en instantes" : "hace instantes";
	}
	const minutes = Math.floor(absMs / 60_000);
	if (minutes < 60) {
		return future ? `en ${minutes} min` : `hace ${minutes} min`;
	}
	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		return future ? `en ${hours} h` : `hace ${hours} h`;
	}
	const days = Math.floor(hours / 24);
	return future ? `en ${days} d` : `hace ${days} d`;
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

export function formatObservationShort(
	isoUtc: string | null | undefined,
	precision: TimePrecision = "instant",
	fallback = "S/D",
): string {
	if (!isoUtc) {
		return fallback;
	}
	const parsed = new Date(isoUtc);
	if (Number.isNaN(parsed.getTime())) {
		return isoUtc;
	}
	const day = SHORT_DAY_FORMATTER.format(parsed).replace(/\.$/, "").trim();
	if (precision === "day") {
		return day;
	}
	return `${day} · ${SHORT_TIME_FORMATTER.format(parsed)}`;
}

export function formatPeakMonthYear(isoUtc: string): string {
	const parsed = new Date(isoUtc);
	if (Number.isNaN(parsed.getTime())) {
		return isoUtc;
	}
	return PEAK_MONTH_YEAR_FORMATTER.format(parsed).replace(/\.$/, "").trim();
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
