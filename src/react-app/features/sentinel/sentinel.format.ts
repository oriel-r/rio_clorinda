const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	day: "numeric",
	month: "short",
	timeZone: "America/Argentina/Cordoba",
});

const FULL_DATE_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
	timeZone: "America/Argentina/Cordoba",
});

export function formatSentinelShortDate(iso: string): string {
	const date = new Date(iso);
	if (!Number.isFinite(date.getTime())) {
		return "Fecha desconocida";
	}
	return SHORT_DATE_FORMATTER.format(date).replace(/\.$/, "");
}

export function formatSentinelDateTime(iso: string): string {
	const date = new Date(iso);
	if (!Number.isFinite(date.getTime())) {
		return "Fecha desconocida";
	}
	return `${FULL_DATE_FORMATTER.format(date)} hs`;
}

export function formatSentinelRelativeAge(
	iso: string,
	nowMs: number = Date.now(),
): string {
	const targetMs = Date.parse(iso);
	if (!Number.isFinite(targetMs)) {
		return "";
	}
	const diffHours = Math.max(0, Math.round((nowMs - targetMs) / 3_600_000));
	if (diffHours < 1) {
		return "hace menos de 1 h";
	}
	if (diffHours < 24) {
		return `hace ${diffHours} h`;
	}
	const diffDays = Math.round(diffHours / 24);
	return diffDays === 1 ? "hace 1 día" : `hace ${diffDays} días`;
}

export function formatCloudCover(cloudCoverPct: number | null): string | null {
	if (cloudCoverPct === null || !Number.isFinite(cloudCoverPct)) {
		return null;
	}
	return `${Math.round(cloudCoverPct)}% nubes`;
}
