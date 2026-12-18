import type {
	AgencyId,
	RawUnit,
	TimePrecision,
} from "../../../../shared/hydrometry";
import type { Logger } from "../../../platform/cloudflare/logger";

export const DEFAULT_SOURCE_TIMEOUT_MS = 10_000;

export type FetchFn = typeof fetch;

export interface SourceClientOptions {
	fetchFn?: FetchFn;
	now?: () => Date;
	timeoutMs?: number;
	logger?: Logger;
}

export interface RawObservationSample {
	rawValue: number;
	rawUnit: RawUnit;
	observedAt: string;
	timePrecision: TimePrecision;
}

export interface RawAgencyPayload {
	sourceAgency: AgencyId;
	externalRef: string;
	stationName?: string;
	latest: RawObservationSample | null;
	dailyDeltaRaw: { value: number; unit: RawUnit } | null;
	deltaPeriodHours: number | null;
	series: RawObservationSample[];
	sourceThresholds?: {
		lowWaterLevelMeters: number | null;
		alertLevelMeters: number | null;
		evacuationLevelMeters: number | null;
	};
}

async function withTimeoutDeadline<T>(
	url: string,
	options: SourceClientOptions,
	init: RequestInit,
	run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
	const timeoutMs = options.timeoutMs ?? DEFAULT_SOURCE_TIMEOUT_MS;
	if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
		throw new RangeError(
			`timeoutMs must be a positive finite number, got ${timeoutMs}`,
		);
	}

	const controller = new AbortController();
	const timeoutError = new Error(
		`Request timed out after ${timeoutMs}ms: ${url}`,
	);
	timeoutError.name = "TimeoutError";
	let timerId: ReturnType<typeof setTimeout> | undefined;

	const externalSignal = init.signal;
	const onExternalAbort = (): void => {
		controller.abort(externalSignal?.reason);
	};
	if (externalSignal) {
		if (externalSignal.aborted) {
			controller.abort(externalSignal.reason);
		} else {
			externalSignal.addEventListener("abort", onExternalAbort, { once: true });
		}
	}

	const abortPromise = new Promise<never>((_resolve, reject) => {
		timerId = setTimeout(() => {
			controller.abort(timeoutError);
			reject(timeoutError);
		}, timeoutMs);
	});

	try {
		const workPromise = run(controller.signal);
		// Prevent unhandled rejection if timeout settles the race before work rejects.
		workPromise.catch(() => undefined);
		return await Promise.race([workPromise, abortPromise]);
	} finally {
		if (timerId !== undefined) {
			clearTimeout(timerId);
		}
		if (externalSignal) {
			externalSignal.removeEventListener("abort", onExternalAbort);
		}
	}
}

export async function fetchWithTimeout(
	url: string,
	options: SourceClientOptions = {},
	init: RequestInit = {},
): Promise<Response> {
	const fetchFn = options.fetchFn ?? fetch;
	return withTimeoutDeadline(url, options, init, (signal) =>
		fetchFn(url, {
			...init,
			signal,
		}),
	);
}

export async function fetchAndReadWithTimeout<T>(
	url: string,
	options: SourceClientOptions = {},
	init: RequestInit = {},
	consumeResponse: (response: Response) => Promise<T>,
): Promise<T> {
	const fetchFn = options.fetchFn ?? fetch;
	return withTimeoutDeadline(url, options, init, async (signal) => {
		const response = await fetchFn(url, {
			...init,
			signal,
		});
		return await consumeResponse(response);
	});
}

const BASIC_HTML_ENTITIES: Record<string, string> = {
	"&nbsp;": " ",
	"&amp;": "&",
	"&lt;": "<",
	"&gt;": ">",
	"&quot;": '"',
	"&#39;": "'",
	"&apos;": "'",
	"&aacute;": "á",
	"&eacute;": "é",
	"&iacute;": "í",
	"&oacute;": "ó",
	"&uacute;": "ú",
	"&uuml;": "ü",
	"&auml;": "ä",
	"&ouml;": "ö",
	"&Aacute;": "Á",
	"&Eacute;": "É",
	"&Iacute;": "Í",
	"&Oacute;": "Ó",
	"&Uacute;": "Ú",
	"&Uuml;": "Ü",
	"&Auml;": "Ä",
	"&Ouml;": "Ö",
	"&ntilde;": "ñ",
	"&Ntilde;": "Ñ",
};

const NAMED_HTML_ENTITY_REGEX = new RegExp(
	`(?:${Object.keys(BASIC_HTML_ENTITIES).join("|")})`,
	"g",
);

export function decodeHtmlEntities(input: string): string {
	return input
		.replace(
			NAMED_HTML_ENTITY_REGEX,
			(entity) => BASIC_HTML_ENTITIES[entity] ?? entity,
		)
		.replace(/&#(\d+);/g, (_match, dec: string) => {
			const codePoint = Number.parseInt(dec, 10);
			return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
				? String.fromCodePoint(codePoint)
				: "";
		})
		.replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => {
			const codePoint = Number.parseInt(hex, 16);
			return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
				? String.fromCodePoint(codePoint)
				: "";
		});
}

export function stripHtmlTags(html: string): string {
	return decodeHtmlEntities(html.replace(/<[^>]*>/g, " "))
		.replace(/\s+/g, " ")
		.trim();
}
