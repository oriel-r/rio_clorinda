const TIMEZONE_BUENOS_AIRES = "America/Argentina/Buenos_Aires";

const SHORT_WEEKDAY_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	weekday: "short",
	day: "numeric",
	timeZone: "UTC",
});

const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();
const timeFormatterCache = new Map<string, Intl.DateTimeFormat>();
const isoDateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getAlertDateTimeFormatter(timezone: string): Intl.DateTimeFormat {
	let formatter = dateTimeFormatterCache.get(timezone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("es-AR", {
			day: "numeric",
			month: "short",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
			timeZone: timezone,
		});
		dateTimeFormatterCache.set(timezone, formatter);
	}
	return formatter;
}

function getAlertTimeFormatter(timezone: string): Intl.DateTimeFormat {
	let formatter = timeFormatterCache.get(timezone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("es-AR", {
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
			timeZone: timezone,
		});
		timeFormatterCache.set(timezone, formatter);
	}
	return formatter;
}

function getIsoDateFormatter(timezone: string): Intl.DateTimeFormat {
	let formatter = isoDateFormatterCache.get(timezone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("en-US", {
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			timeZone: timezone,
		});
		isoDateFormatterCache.set(timezone, formatter);
	}
	return formatter;
}

function formatLocalIsoDate(ms: number, timezone: string): string {
	const parts = getIsoDateFormatter(timezone).formatToParts(new Date(ms));
	const year = parts.find((part) => part.type === "year")?.value ?? "";
	const month = parts.find((part) => part.type === "month")?.value ?? "";
	const day = parts.find((part) => part.type === "day")?.value ?? "";
	return `${year}-${month}-${day}`;
}

function formatAlertInstant(ms: number, timezone: string): string {
	return getAlertDateTimeFormatter(timezone)
		.format(new Date(ms))
		.replace(/\.$/, "")
		.trim();
}

function formatAlertTime(ms: number, timezone: string): string {
	return getAlertTimeFormatter(timezone).format(new Date(ms)).trim();
}

function parseIsoMs(iso: string | null): number | null {
	if (!iso) {
		return null;
	}
	const ms = Date.parse(iso);
	return Number.isFinite(ms) ? ms : null;
}

function normalizeZero(value: number): number {
	return Object.is(value, -0) ? 0 : value;
}

export function formatTempC(
	value: number | null | undefined,
	fallback = "—",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	return `${Math.round(normalizeZero(value))}°`;
}

export function formatMm(
	value: number | null | undefined,
	fallback = "S/D",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	const rounded = Math.round(Math.max(0, normalizeZero(value)) * 10) / 10;
	return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} mm`;
}

export function formatWindKmh(
	value: number | null | undefined,
	fallback = "S/D",
): string {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	return `${Math.round(Math.max(0, normalizeZero(value)))} km/h`;
}

export function formatProbabilityPct(
	value: number | null | undefined,
): string | null {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return null;
	}
	return `${Math.min(100, Math.max(0, Math.round(value)))}%`;
}

export function formatForecastDayLabel(dateIso: string, index: number): string {
	if (index === 0) {
		return "Hoy";
	}
	if (index === 1) {
		return "Mañana";
	}
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
	if (!match) {
		return dateIso;
	}
	const utcDate = new Date(
		Date.UTC(
			Number.parseInt(match[1], 10),
			Number.parseInt(match[2], 10) - 1,
			Number.parseInt(match[3], 10),
			12,
		),
	);
	const formatted = SHORT_WEEKDAY_FORMATTER.format(utcDate)
		.replace(/\./g, "")
		.trim();
	return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatAlertWindow(
	startsAt: string | null,
	expiresAt: string | null,
	nowMs: number = Date.now(),
	timezone: string = TIMEZONE_BUENOS_AIRES,
): string | null {
	const startMs = parseIsoMs(startsAt);
	const endMs = parseIsoMs(expiresAt);
	const isUpcoming = startMs !== null && startMs > nowMs;
	const startText =
		startMs !== null ? formatAlertInstant(startMs, timezone) : null;
	const endText = endMs !== null ? formatAlertInstant(endMs, timezone) : null;
	if (startText && endText) {
		return isUpcoming
			? `Prevista: ${startText} – ${endText}`
			: `Vigente: ${startText} – ${endText}`;
	}
	if (endText) {
		return `Vigente hasta ${endText}`;
	}
	if (startText) {
		return isUpcoming
			? `Prevista desde ${startText}`
			: `Desde ${startText}`;
	}
	return null;
}

export function formatAlertSummaryTiming(
	startsAt: string | null,
	expiresAt: string | null,
	nowMs: number = Date.now(),
	timezone: string = TIMEZONE_BUENOS_AIRES,
): string | null {
	const startMs = parseIsoMs(startsAt);
	const endMs = parseIsoMs(expiresAt);
	if (startMs === null && endMs === null) {
		return null;
	}

	const todayIso = formatLocalIsoDate(nowMs, timezone);
	const startDateIso =
		startMs !== null ? formatLocalIsoDate(startMs, timezone) : null;
	const endDateIso =
		endMs !== null ? formatLocalIsoDate(endMs, timezone) : null;

	if (startMs !== null && endMs !== null) {
		if (startDateIso === todayIso && endDateIso === todayIso) {
			return `Hoy · ${formatAlertTime(startMs, timezone)} – ${formatAlertTime(endMs, timezone)}`;
		}
		if (startDateIso === todayIso) {
			return `Hoy · ${formatAlertTime(startMs, timezone)} – ${formatAlertInstant(endMs, timezone)}`;
		}
		if (startDateIso === endDateIso) {
			return `${formatAlertInstant(startMs, timezone)} – ${formatAlertTime(endMs, timezone)}`;
		}
		return `${formatAlertInstant(startMs, timezone)} – ${formatAlertInstant(endMs, timezone)}`;
	}

	if (endMs !== null) {
		return endDateIso === todayIso
			? `Hoy · hasta ${formatAlertTime(endMs, timezone)}`
			: `Hasta ${formatAlertInstant(endMs, timezone)}`;
	}

	if (startMs !== null) {
		return startDateIso === todayIso
			? `Hoy · desde ${formatAlertTime(startMs, timezone)}`
			: `Desde ${formatAlertInstant(startMs, timezone)}`;
	}

	return null;
}

export function formatAlertDayWindow(
	startsAt: string | null,
	expiresAt: string | null,
	dayDateIso: string,
	nowMs: number = Date.now(),
	timezone: string = TIMEZONE_BUENOS_AIRES,
): string | null {
	const startMs = parseIsoMs(startsAt);
	const endMs = parseIsoMs(expiresAt);
	if (startMs !== null && endMs !== null) {
		const startDateIso = formatLocalIsoDate(startMs, timezone);
		const endDateIso = formatLocalIsoDate(endMs, timezone);
		if (startDateIso === dayDateIso && endDateIso === dayDateIso) {
			const prefix = startMs > nowMs ? "Prevista" : "Vigente";
			return `${prefix}: ${formatAlertTime(startMs, timezone)} – ${formatAlertTime(endMs, timezone)}`;
		}
	}
	return formatAlertWindow(startsAt, expiresAt, nowMs, timezone);
}
