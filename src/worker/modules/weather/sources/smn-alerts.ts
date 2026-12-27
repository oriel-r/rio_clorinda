import { z } from "zod";
import {
	WEATHER_CITY_CATALOG_BY_ID,
	type WeatherAlert,
	type WeatherAlertSeverity,
} from "../../../../shared/weather";
import {
	fetchAndReadWithTimeout,
	type SourceClientOptions,
} from "../../hydrometry/sources/types";

export const SMN_SWIC_WFS_URL = "https://severeweather.wmo.int/f/ows";
export const SMN_OFFICIAL_ALERTS_URL = "https://www.smn.gob.ar/alertas";

// SWIC PostGIS stores UTC timestamps in Hong Kong Time (UTC+8) and serializes them with a Z suffix.
const SWIC_UTC_OFFSET_CORRECTION_MS = 8 * 3_600_000;

const swicFeatureSchema = z.object({
	id: z.string().optional(),
	properties: z.object({
		event: z.string().nullable().optional(),
		areadesc: z.string().nullable().optional(),
		sent: z.string().nullable().optional(),
		expires: z.string().nullable().optional(),
		effective: z.string().nullable().optional(),
		onset: z.string().nullable().optional(),
		capurl: z.string().nullable().optional(),
		s: z.union([z.number(), z.string()]).nullable().optional(),
	}),
});

const swicResponseSchema = z.object({
	features: z.array(swicFeatureSchema),
});

function parseSwicTimestampToUtcIso(raw: string | null | undefined): string | null {
	if (!raw) {
		return null;
	}
	const trimmed = raw.trim();
	if (!trimmed) {
		return null;
	}
	const normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
	const withZone = /Z$|[+-]\d{2}:?\d{2}$/i.test(normalized)
		? normalized
		: `${normalized}Z`;
	const parsedMs = Date.parse(withZone);
	if (!Number.isFinite(parsedMs)) {
		return null;
	}
	return new Date(parsedMs + SWIC_UTC_OFFSET_CORRECTION_MS).toISOString();
}

function mapSwicSeverity(raw: number | string | null | undefined): WeatherAlertSeverity | null {
	const value = typeof raw === "string" ? Number.parseInt(raw, 10) : raw;
	if (value === 2) {
		return "yellow";
	}
	if (value === 3) {
		return "orange";
	}
	if (value === 4) {
		return "red";
	}
	return null;
}

export function buildSmnSwicWfsUrl(): string {
	const clorinda = WEATHER_CITY_CATALOG_BY_ID.get("clorinda");
	const lng = clorinda?.coordinates[0] ?? -57.7185;
	const lat = clorinda?.coordinates[1] ?? -25.2848;
	const params = new URLSearchParams({
		service: "WFS",
		version: "1.0.0",
		request: "GetFeature",
		typeName: "local_postgis:postgis_geojsons",
		outputFormat: "application/json",
		propertyName:
			"event,areadesc,sent,expires,effective,onset,mem,capurl,s,rlink",
		CQL_FILTER: `mem='050' AND INTERSECTS(wkb_geometry, POINT(${lng} ${lat}))`,
	});
	return `${SMN_SWIC_WFS_URL}?${params.toString()}`;
}

export function parseSmnSwicAlertsResponse(
	json: unknown,
	now: Date = new Date(),
): WeatherAlert[] {
	const parsed = swicResponseSchema.parse(json);
	const nowMs = now.getTime();
	const deduped = new Map<string, WeatherAlert>();

	for (const feature of parsed.features) {
		const props = feature.properties;
		const severity = mapSwicSeverity(props.s);
		if (!severity) {
			continue;
		}
		const event = props.event?.trim();
		if (!event) {
			continue;
		}

		const expiresAt = parseSwicTimestampToUtcIso(props.expires);
		if (!expiresAt || Date.parse(expiresAt) <= nowMs) {
			continue;
		}

		const issuedAt = parseSwicTimestampToUtcIso(props.sent);
		const startsAt =
			parseSwicTimestampToUtcIso(props.effective) ??
			parseSwicTimestampToUtcIso(props.onset);
		const areaDesc = props.areadesc?.trim() ?? "";

		const dedupeKey = `${event.toLowerCase()}|${severity}|${expiresAt}`;
		const existing = deduped.get(dedupeKey);
		if (existing) {
			const existingIssuedMs = existing.issuedAt
				? Date.parse(existing.issuedAt)
				: -Infinity;
			const nextIssuedMs = issuedAt ? Date.parse(issuedAt) : -Infinity;
			const safeExistingMs = Number.isFinite(existingIssuedMs)
				? existingIssuedMs
				: -Infinity;
			const safeNextMs = Number.isFinite(nextIssuedMs)
				? nextIssuedMs
				: -Infinity;
			if (safeNextMs <= safeExistingMs) {
				continue;
			}
		}

		const severityLabel =
			severity === "red"
				? "Alerta roja"
				: severity === "orange"
					? "Alerta naranja"
					: "Alerta amarilla";

		deduped.set(dedupeKey, {
			id: `smn:${feature.id ?? dedupeKey}`,
			severity,
			origin: "official",
			agency: "smn_ar",
			title: `${severityLabel}: ${event}`,
			description: areaDesc
				? `Área afectada: ${areaDesc}`
				: "Aviso oficial del Servicio Meteorológico Nacional para el área de Clorinda.",
			issuedAt,
			startsAt,
			expiresAt,
			sourceUrl: SMN_OFFICIAL_ALERTS_URL,
		});
	}

	return Array.from(deduped.values());
}

export async function fetchSmnClorindaAlerts(
	options: SourceClientOptions = {},
): Promise<WeatherAlert[]> {
	const now = options.now?.() ?? new Date();
	const url = buildSmnSwicWfsUrl();
	return fetchAndReadWithTimeout(
		url,
		options,
		{
			headers: { Accept: "application/json" },
		},
		async (response) => {
			if (!response.ok) {
				throw new Error(`SMN SWIC WFS returned HTTP ${response.status}`);
			}
			const json: unknown = await response.json();
			return parseSmnSwicAlertsResponse(json, now);
		},
	);
}
