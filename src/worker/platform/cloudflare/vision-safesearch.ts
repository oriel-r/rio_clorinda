const ANNOTATE_URL = "https://vision.googleapis.com/v1/images:annotate";
const DEFAULT_TIMEOUT_MS = 8_000;
const BASE64_CHUNK_SIZE = 0x2000;

export const SAFE_SEARCH_CATEGORIES = [
	"adult",
	"spoof",
	"medical",
	"violence",
	"racy",
] as const;

export type SafeSearchCategory = (typeof SAFE_SEARCH_CATEGORIES)[number];

export const SAFE_SEARCH_LIKELIHOODS = [
	"UNKNOWN",
	"VERY_UNLIKELY",
	"UNLIKELY",
	"POSSIBLE",
	"LIKELY",
	"VERY_LIKELY",
] as const;

export type SafeSearchLikelihood = (typeof SAFE_SEARCH_LIKELIHOODS)[number];

export type SafeSearchAnnotation = Record<
	SafeSearchCategory,
	SafeSearchLikelihood
>;

export const BLOCKING_SAFE_SEARCH_CATEGORIES = [
	"adult",
	"violence",
	"racy",
] as const satisfies readonly SafeSearchCategory[];

export const BLOCKING_SAFE_SEARCH_LIKELIHOODS = [
	"LIKELY",
	"VERY_LIKELY",
] as const satisfies readonly SafeSearchLikelihood[];

/** Google reports transient conditions with these canonical gRPC codes. */
const RETRYABLE_GRPC_CODES = new Set([4, 8, 10, 14]);

export interface ImageModerator {
	moderateImage(bytes: Uint8Array): Promise<SafeSearchAnnotation>;
}

export interface VisionModeratorOptions {
	fetchFn?: typeof fetch;
	timeoutMs?: number;
}

export class ImageModerationRequestError extends Error {
	constructor(
		message: string,
		readonly retryable: boolean,
	) {
		super(message);
		this.name = "ImageModerationRequestError";
	}
}

interface VisionAnnotateResponse {
	responses?: Array<{
		safeSearchAnnotation?: Partial<Record<SafeSearchCategory, string>>;
		error?: { code?: number; message?: string };
	}>;
}

function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += BASE64_CHUNK_SIZE) {
		binary += String.fromCharCode(
			...bytes.subarray(offset, offset + BASE64_CHUNK_SIZE),
		);
	}
	return btoa(binary);
}

function toLikelihood(value: string | undefined): SafeSearchLikelihood {
	return (SAFE_SEARCH_LIKELIHOODS as readonly string[]).includes(value ?? "")
		? (value as SafeSearchLikelihood)
		: "UNKNOWN";
}

function isRetryableStatus(status: number): boolean {
	// Auth/configuration failures are retried so a transient secret rotation
	// does not purge user content before the 24h sweep expires it.
	return (
		status === 401 ||
		status === 403 ||
		status === 408 ||
		status === 429 ||
		status >= 500
	);
}

export function isSafeSearchFlagged(
	annotation: SafeSearchAnnotation,
): SafeSearchCategory[] {
	return BLOCKING_SAFE_SEARCH_CATEGORIES.filter((category) =>
		(BLOCKING_SAFE_SEARCH_LIKELIHOODS as readonly string[]).includes(
			annotation[category],
		),
	);
}

export function createVisionSafeSearchModerator(
	apiKey: string,
	options: VisionModeratorOptions = {},
): ImageModerator {
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	return {
		async moderateImage(bytes) {
			if (bytes.byteLength === 0) {
				throw new ImageModerationRequestError(
					"Our source image is empty",
					false,
				);
			}
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), timeoutMs);
			let response: Response;
			try {
				response = await fetchFn(ANNOTATE_URL, {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						"X-Goog-Api-Key": apiKey,
					},
					body: JSON.stringify({
						requests: [
							{
								image: { content: toBase64(bytes) },
								features: [{ type: "SAFE_SEARCH_DETECTION" }],
							},
						],
					}),
					signal: controller.signal,
				});
			} catch (cause) {
				throw new ImageModerationRequestError(
					`Vision request failed: ${cause instanceof Error ? cause.message : String(cause)}`,
					true,
				);
			} finally {
				clearTimeout(timer);
			}

			if (!response.ok) {
				const detail = (await response.text().catch(() => "")).slice(0, 200);
				throw new ImageModerationRequestError(
					`Vision responded ${response.status}${detail ? `: ${detail}` : ""}`,
					isRetryableStatus(response.status),
				);
			}

			let payload: VisionAnnotateResponse;
			try {
				payload = (await response.json()) as VisionAnnotateResponse;
			} catch {
				throw new ImageModerationRequestError(
					"Vision returned an unreadable body",
					true,
				);
			}

			const result = payload.responses?.[0];
			if (!result) {
				throw new ImageModerationRequestError(
					"Vision returned no annotation",
					true,
				);
			}
			if (result.error) {
				throw new ImageModerationRequestError(
					`Vision annotation failed: ${result.error.code ?? "unknown"} ${result.error.message ?? ""}`.trim(),
					RETRYABLE_GRPC_CODES.has(result.error.code ?? -1),
				);
			}
			const annotation = result.safeSearchAnnotation;
			if (!annotation) {
				throw new ImageModerationRequestError(
					"Vision returned no SafeSearch annotation",
					false,
				);
			}

			return {
				adult: toLikelihood(annotation.adult),
				spoof: toLikelihood(annotation.spoof),
				medical: toLikelihood(annotation.medical),
				violence: toLikelihood(annotation.violence),
				racy: toLikelihood(annotation.racy),
			};
		},
	};
}
