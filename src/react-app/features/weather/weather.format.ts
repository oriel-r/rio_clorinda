const TIMEZONE_BUENOS_AIRES = "America/Argentina/Buenos_Aires";

const SHORT_WEEKDAY_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	weekday: "short",
	day: "numeric",
	timeZone: "UTC",
});

const ALERT_INSTANT_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
	timeZone: TIMEZONE_BUENOS_AIRES,
});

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
): string | null {
	const formatPart = (iso: string): string | null => {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) {
			return null;
		}
		return ALERT_INSTANT_FORMATTER.format(date).replace(/\.$/, "").trim();
	};

	const startText = startsAt ? formatPart(startsAt) : null;
	const endText = expiresAt ? formatPart(expiresAt) : null;
	if (startText && endText) {
		return `Vigente: ${startText} – ${endText}`;
	}
	if (endText) {
		return `Vigente hasta ${endText}`;
	}
	if (startText) {
		return `Desde ${startText}`;
	}
	return null;
}
