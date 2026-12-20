import type {
	WeatherAlert,
	WeatherAlertSeverity,
} from "../../../../shared/weather";
import {
	TIMEZONE_ASUNCION,
	zonedWallClockToUtcIso,
} from "../../hydrometry/sources/timezone";
import {
	fetchAndReadWithTimeout,
	stripHtmlTags,
	type SourceClientOptions,
} from "../../hydrometry/sources/types";

export const DMH_AVISOS_URL = "https://www.meteorologia.gov.py/avisos/";
export const DMH_AVISO_MAX_AGE_MS = 6 * 3_600_000;

const ASUNCION_MATCH_TOKENS = [
	"asuncion",
	"central",
	"capital",
	"todo el pais",
	"toda la region oriental",
];

function normalizeForMatch(value: string): string {
	return value
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();
}

function affectsAsuncion(zoneText: string, departmentsText: string): boolean {
	const haystack = normalizeForMatch(`${zoneText} ${departmentsText}`);
	return ASUNCION_MATCH_TOKENS.some((token) => haystack.includes(token));
}

function inferDmhSeverity(text: string): WeatherAlertSeverity {
	const normalized = normalizeForMatch(text);
	if (/\b(?:fuerte|fuertes|severo|severos|intenso|intensos|extremo)\b/.test(normalized)) {
		return "orange";
	}
	return "yellow";
}

function parseDmhEmissionUtcIso(
	dateRaw: string | null,
	timeRaw: string | null,
): string | null {
	if (!dateRaw) {
		return null;
	}
	const dateMatch = /(\d{2})\/(\d{2})\/(\d{4})/.exec(dateRaw);
	if (!dateMatch) {
		return null;
	}
	const day = Number.parseInt(dateMatch[1], 10);
	const month = Number.parseInt(dateMatch[2], 10);
	const year = Number.parseInt(dateMatch[3], 10);

	const timeMatch = timeRaw ? /(\d{2}):(\d{2})(?::(\d{2}))?/.exec(timeRaw) : null;
	const hour = timeMatch ? Number.parseInt(timeMatch[1], 10) : 0;
	const minute = timeMatch ? Number.parseInt(timeMatch[2], 10) : 0;
	const second = timeMatch?.[3] ? Number.parseInt(timeMatch[3], 10) : 0;

	try {
		return zonedWallClockToUtcIso(
			{ year, month, day, hour, minute, second },
			TIMEZONE_ASUNCION,
		);
	} catch {
		return null;
	}
}

export function parseDmhAvisosHtml(
	html: string,
	now: Date = new Date(),
): WeatherAlert[] {
	// Strip HTML comments first: DMH keeps an inactive commented-out section with duplicate markup.
	const uncommented = html.replace(/<!--[\s\S]*?-->/g, "");
	const entryMatch =
		/<div\s+class=["'][^"']*entry-content[^"']*["'][^>]*>([\s\S]*?)<\/article>/i.exec(
			uncommented,
		);
	const content = entryMatch ? entryMatch[1] : uncommented;

	const titleMatch = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(content);
	if (!titleMatch) {
		return [];
	}
	const rawTitle = stripHtmlTags(titleMatch[1]);
	const title = rawTitle.replace(/^fen[oó]meno esperado:\s*/i, "").trim();
	if (!title || /no\s+hay\s+avisos?/i.test(title)) {
		return [];
	}

	const paragraphs = Array.from(content.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)).map(
		(match) => stripHtmlTags(match[1]),
	);

	let dateText: string | null = null;
	let timeText: string | null = null;
	let zoneText = "";
	let departmentsText = "";
	const descriptionParts: string[] = [];

	for (const paragraph of paragraphs) {
		if (!paragraph) {
			continue;
		}
		if (/^fecha:/i.test(paragraph)) {
			dateText = paragraph.replace(/^fecha:\s*/i, "").trim();
		} else if (/^hora de emisi[oó]n:/i.test(paragraph)) {
			timeText = paragraph.replace(/^hora de emisi[oó]n:\s*/i, "").trim();
		} else if (/^zona de cobertura:/i.test(paragraph)) {
			zoneText = paragraph.replace(/^zona de cobertura:\s*/i, "").trim();
		} else if (/^departamentos? afectados?:/i.test(paragraph)) {
			departmentsText = paragraph
				.replace(/^departamentos? afectados?:\s*/i, "")
				.trim();
		} else {
			descriptionParts.push(paragraph);
		}
	}

	if (!affectsAsuncion(zoneText, departmentsText)) {
		return [];
	}

	const issuedAt = parseDmhEmissionUtcIso(dateText, timeText);
	if (!issuedAt) {
		return [];
	}
	const issuedAtMs = Date.parse(issuedAt);
	const expiresAtMs = issuedAtMs + DMH_AVISO_MAX_AGE_MS;
	if (expiresAtMs <= now.getTime()) {
		return [];
	}

	const severity = inferDmhSeverity(`${title} ${descriptionParts.join(" ")}`);
	const description = [
		...descriptionParts,
		departmentsText ? `Departamentos afectados: ${departmentsText}` : "",
	]
		.filter(Boolean)
		.join(" ");

	return [
		{
			id: `dmh:${issuedAt}`,
			severity,
			origin: "official",
			agency: "dmh_py",
			title,
			description: description || null,
			issuedAt,
			startsAt: issuedAt,
			expiresAt: new Date(expiresAtMs).toISOString(),
			sourceUrl: DMH_AVISOS_URL,
		},
	];
}

export async function fetchDmhAsuncionAlerts(
	options: SourceClientOptions = {},
): Promise<WeatherAlert[]> {
	const now = options.now?.() ?? new Date();
	return fetchAndReadWithTimeout(
		DMH_AVISOS_URL,
		options,
		{
			headers: { Accept: "text/html" },
		},
		async (response) => {
			if (!response.ok) {
				throw new Error(`DMH avisos returned HTTP ${response.status}`);
			}
			const html = await response.text();
			return parseDmhAvisosHtml(html, now);
		},
	);
}
