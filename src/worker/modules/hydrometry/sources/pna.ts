import {
	TIMEZONE_BUENOS_AIRES,
	zonedWallClockToUtcIso,
} from "./timezone";
import {
	decodeHtmlEntities,
	fetchAndReadWithTimeout,
	stripHtmlTags,
	type RawAgencyPayload,
	type RawObservationSample,
	type SourceClientOptions,
} from "./types";

export const PNA_ALTURAS_URL =
	"https://contenidosweb.prefecturanaval.gob.ar/alturas/";
export const PNA_PILCOMAYO_PORT_NAME = "PILCOMAYO";
export const PNA_PILCOMAYO_PORT_ID = "490";

export class PnaSourceError extends Error {
	readonly portRef: string;
	readonly status?: number;
	override readonly cause?: unknown;

	constructor(
		message: string,
		portRef: string,
		options?: { status?: number; cause?: unknown },
	) {
		super(message);
		this.name = "PnaSourceError";
		this.portRef = portRef;
		this.status = options?.status;
		this.cause = options?.cause;
	}
}

const PNA_MONTH_MAP: Readonly<Record<string, number>> = {
	JAN: 1,
	ENE: 1,
	FEB: 2,
	MAR: 3,
	APR: 4,
	ABR: 4,
	MAY: 5,
	JUN: 6,
	JUL: 7,
	AUG: 8,
	AGO: 8,
	SEP: 9,
	SET: 9,
	OCT: 10,
	NOV: 11,
	DEC: 12,
	DIC: 12,
};

const UNAVAILABLE_TOKENS = new Set([
	"",
	"-",
	"S/E",
	"S/E.",
	"S/D",
	"S/D.",
	"N/D",
	"N/D.",
]);

export function parsePnaTimestampToUtcIso(raw: string): string | null {
	const cleaned = stripHtmlTags(raw).toUpperCase();
	const match = /^(\d{1,2})\/([A-Z]{3})\/(\d{2})\s*-\s*(\d{2})(\d{2})$/.exec(
		cleaned,
	);
	if (!match) {
		return null;
	}

	const day = Number.parseInt(match[1], 10);
	const month = PNA_MONTH_MAP[match[2]];
	const twoDigitYear = Number.parseInt(match[3], 10);
	const hour = Number.parseInt(match[4], 10);
	const minute = Number.parseInt(match[5], 10);

	if (month === undefined) {
		return null;
	}

	const year = twoDigitYear >= 70 ? 1900 + twoDigitYear : 2000 + twoDigitYear;

	try {
		return zonedWallClockToUtcIso(
			{ year, month, day, hour, minute, second: 0 },
			TIMEZONE_BUENOS_AIRES,
		);
	} catch {
		return null;
	}
}

function parseStrictPnaDecimal(raw: string): number | null {
	const cleaned = stripHtmlTags(raw).trim();
	if (UNAVAILABLE_TOKENS.has(cleaned.toUpperCase())) {
		return null;
	}
	if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(cleaned)) {
		return null;
	}
	const parsed = Number(cleaned.replace(",", "."));
	if (!Number.isFinite(parsed)) {
		return null;
	}
	return Object.is(parsed, -0) ? 0 : parsed;
}

function parsePnaPeriodoHours(raw: string): number | null {
	const cleaned = stripHtmlTags(raw).trim();
	if (UNAVAILABLE_TOKENS.has(cleaned.toUpperCase())) {
		return null;
	}
	const match = /^(\d+)(?:\s*(?:h|hs|hrs))?$/i.exec(cleaned);
	if (!match) {
		return null;
	}
	const hours = Number.parseInt(match[1], 10);
	return Number.isFinite(hours) ? hours : null;
}

interface ParsedCell {
	tag: "th" | "td";
	rawHtml: string;
	text: string;
	dataLabel: string | null;
}

function normalizePnaLabel(raw: string): string {
	return decodeHtmlEntities(raw)
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/:/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.toLowerCase();
}

function extractRowCells(rowHtml: string): ParsedCell[] {
	const cells: ParsedCell[] = [];
	const cellRegex = /<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
	let match: RegExpExecArray | null;
	while ((match = cellRegex.exec(rowHtml)) !== null) {
		const tag = match[1].toLowerCase() === "th" ? "th" : "td";
		const attrs = match[2];
		const rawHtml = match[3];
		const dataLabelMatch =
			/\bdata-label\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
		const rawDataLabel =
			dataLabelMatch?.[1] ?? dataLabelMatch?.[2] ?? dataLabelMatch?.[3] ?? null;
		cells.push({
			tag,
			rawHtml,
			text: stripHtmlTags(rawHtml),
			dataLabel: rawDataLabel ? normalizePnaLabel(rawDataLabel) : null,
		});
	}
	return cells;
}

function extractPnaPortIdFromRow(cells: readonly ParsedCell[]): string | null {
	for (const cell of cells) {
		const cleanedHtml = decodeHtmlEntities(
			cell.rawHtml.replace(/[\r\n]+/g, ""),
		);
		const match = /[?&]id=(\d+)/i.exec(cleanedHtml);
		if (match) {
			return match[1];
		}
	}
	return null;
}

function resolvePnaCellText(
	cells: readonly ParsedCell[],
	headers: readonly string[] | null,
	matchesLabel: (label: string) => boolean,
	fallbackIndex: number | null,
): string {
	const byDataLabel = cells.find(
		(cell) => cell.dataLabel !== null && matchesLabel(cell.dataLabel),
	);
	if (byDataLabel) {
		return byDataLabel.text;
	}

	if (headers && headers.length === cells.length) {
		const headerIdx = headers.findIndex(matchesLabel);
		if (headerIdx !== -1) {
			return cells[headerIdx].text;
		}
	}

	if (fallbackIndex !== null && fallbackIndex >= 0 && fallbackIndex < cells.length) {
		return cells[fallbackIndex].text;
	}

	return "";
}

export function parsePnaCurrentTable(
	html: string,
	portName: string = PNA_PILCOMAYO_PORT_NAME,
	portId?: string,
): RawAgencyPayload {
	const trimmedTarget = portName.trim();
	if (trimmedTarget.length === 0 && !portId) {
		throw new PnaSourceError("Target PNA port name/id must be non-empty", portName);
	}

	const normalizedTargetName = trimmedTarget.toUpperCase();
	const effectivePortId =
		portId?.trim() ||
		(normalizedTargetName === PNA_PILCOMAYO_PORT_NAME
			? PNA_PILCOMAYO_PORT_ID
			: /^\d+$/.test(trimmedTarget)
				? trimmedTarget
				: undefined);

	const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, " ");
	const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
	let rowMatch: RegExpExecArray | null;
	let currentHeaders: string[] | null = null;
	let matchedHeaders: string[] | null = null;
	let matchedCells: ParsedCell[] | null = null;
	let matchedRowPortId: string | null = null;

	while ((rowMatch = rowRegex.exec(htmlWithoutComments)) !== null) {
		const cells = extractRowCells(rowMatch[1]);
		if (cells.length < 10) {
			continue;
		}
		// Capture header labels from all-<th> rows and skip them as data rows.
		if (cells.every((cell) => cell.tag === "th")) {
			currentHeaders = cells.map((cell) => normalizePnaLabel(cell.text));
			continue;
		}

		const rowPortCellText = resolvePnaCellText(
			cells,
			currentHeaders,
			(label) => label === "puerto",
			0,
		);
		const rowPortName = rowPortCellText.toUpperCase();
		const rowPortId = extractPnaPortIdFromRow(cells);

		const nameMatches =
			normalizedTargetName.length > 0 && rowPortName === normalizedTargetName;
		const idMatches =
			effectivePortId !== undefined && rowPortId === effectivePortId;

		if (nameMatches || idMatches) {
			matchedCells = cells;
			matchedHeaders = currentHeaders;
			matchedRowPortId = rowPortId;
			break;
		}
	}

	if (!matchedCells) {
		throw new PnaSourceError(
			`Port row "${portName}" not found in PNA alturas HTML table`,
			effectivePortId ?? portName,
		);
	}

	const stationName =
		resolvePnaCellText(
			matchedCells,
			matchedHeaders,
			(label) => label === "puerto",
			0,
		) || portName;
	const rawValue = parseStrictPnaDecimal(
		resolvePnaCellText(
			matchedCells,
			matchedHeaders,
			(label) =>
				label === "ultimo registro" ||
				label === "ult. registro" ||
				label === "ult registro" ||
				label === "ultimo",
			2,
		),
	);
	const variationValue = parseStrictPnaDecimal(
		resolvePnaCellText(
			matchedCells,
			matchedHeaders,
			(label) => label === "variacion" || label === "variac",
			3,
		),
	);
	const periodHours = parsePnaPeriodoHours(
		resolvePnaCellText(
			matchedCells,
			matchedHeaders,
			(label) => label === "periodo",
			4,
		),
	);
	const observedAt = parsePnaTimestampToUtcIso(
		resolvePnaCellText(
			matchedCells,
			matchedHeaders,
			(label) => label === "fecha hora" || label === "fecha y hora",
			5,
		),
	);

	const alertFallbackIndex =
		matchedCells.length >= 12
			? 10
			: matchedCells.length === 11
				? 9
				: null;
	const evacFallbackIndex =
		matchedCells.length >= 12
			? 11
			: matchedCells.length === 11
				? 10
				: null;

	const alertText = resolvePnaCellText(
		matchedCells,
		matchedHeaders,
		(label) => label === "alerta" || label.startsWith("nivel de alerta"),
		alertFallbackIndex,
	);
	const evacText = resolvePnaCellText(
		matchedCells,
		matchedHeaders,
		(label) =>
			label === "evacuacion" || label.startsWith("nivel de evacuacion"),
		evacFallbackIndex,
	);

	const alertLevelMeters =
		alertText.length > 0 ? parseStrictPnaDecimal(alertText) : null;
	const evacuationLevelMeters =
		evacText.length > 0 ? parseStrictPnaDecimal(evacText) : null;

	const externalRef = matchedRowPortId ?? effectivePortId ?? stationName;
	const sourceThresholds =
		alertLevelMeters !== null || evacuationLevelMeters !== null
			? {
					lowWaterLevelMeters: null,
					alertLevelMeters,
					evacuationLevelMeters,
				}
			: undefined;

	if (rawValue === null || observedAt === null) {
		return {
			sourceAgency: "pna",
			externalRef,
			stationName,
			latest: null,
			dailyDeltaRaw: null,
			deltaPeriodHours: null,
			series: [],
			sourceThresholds,
		};
	}

	const latest: RawObservationSample = {
		rawValue,
		rawUnit: "m",
		observedAt,
		timePrecision: "instant",
	};

	let dailyDeltaRaw: { value: number; unit: "m" } | null = null;
	let deltaPeriodHours: number | null = null;
	if (periodHours !== null && periodHours > 0 && variationValue !== null) {
		dailyDeltaRaw = { value: variationValue, unit: "m" };
		deltaPeriodHours = periodHours;
	}

	return {
		sourceAgency: "pna",
		externalRef,
		stationName,
		latest,
		dailyDeltaRaw,
		deltaPeriodHours,
		series: [latest],
		sourceThresholds,
	};
}

export async function fetchPnaPortReading(
	portName: string = PNA_PILCOMAYO_PORT_NAME,
	options: SourceClientOptions & { portId?: string } = {},
): Promise<RawAgencyPayload> {
	const portRef = options.portId ?? portName;

	let html: string;
	try {
		html = await fetchAndReadWithTimeout(
			PNA_ALTURAS_URL,
			options,
			{
				headers: {
					Accept: "text/html,application/xhtml+xml",
				},
			},
			async (response) => {
				if (!response.ok) {
					throw new PnaSourceError(
						`PNA HTTP ${response.status} for port ${portRef}`,
						portRef,
						{ status: response.status },
					);
				}

				const text = await response.text();
				if (text.trim().length === 0) {
					throw new PnaSourceError(
						`Empty HTML body from PNA for port ${portRef}`,
						portRef,
						{ status: response.status },
					);
				}
				return text;
			},
		);
	} catch (error) {
		if (error instanceof PnaSourceError) {
			throw error;
		}
		const message =
			error instanceof Error ? error.message : "Unknown network error";
		throw new PnaSourceError(
			`PNA request failed for port ${portRef}: ${message}`,
			portRef,
			{ cause: error },
		);
	}

	return parsePnaCurrentTable(html, portName, options.portId);
}
