import { describe, expect, it } from "vitest";
import {
	ImageModerationRequestError,
	type SafeSearchAnnotation,
	createVisionSafeSearchModerator,
	isSafeSearchFlagged,
} from "./vision-safesearch";

const SAFE: SafeSearchAnnotation = {
	adult: "VERY_UNLIKELY",
	spoof: "UNLIKELY",
	medical: "UNLIKELY",
	violence: "VERY_UNLIKELY",
	racy: "UNLIKELY",
};

const IMAGE_BYTES = new TextEncoder().encode("image-bytes");

interface CapturedRequest {
	url: string;
	init: RequestInit | undefined;
}

function stubFetch(
	respond: (request: CapturedRequest) => Response | Promise<Response>,
): { fetchFn: typeof fetch; requests: CapturedRequest[] } {
	const requests: CapturedRequest[] = [];
	const fetchFn = (async (
		input: RequestInfo | URL,
		init?: RequestInit,
	): Promise<Response> => {
		const request = { url: String(input), init };
		requests.push(request);
		return await respond(request);
	}) as typeof fetch;
	return { fetchFn, requests };
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("createVisionSafeSearchModerator", () => {
	it("posts a SafeSearch request authenticated with the API key", async () => {
		const { fetchFn, requests } = stubFetch(() =>
			jsonResponse({ responses: [{ safeSearchAnnotation: SAFE }] }),
		);
		const moderator = createVisionSafeSearchModerator("secret-key", {
			fetchFn,
		});

		await expect(moderator.moderateImage(IMAGE_BYTES)).resolves.toEqual(SAFE);

		expect(requests).toHaveLength(1);
		const [request] = requests;
		expect(request?.url).toBe(
			"https://vision.googleapis.com/v1/images:annotate",
		);
		expect(request?.init?.method).toBe("POST");
		expect(request?.init?.headers).toMatchObject({
			"Content-Type": "application/json",
			"X-Goog-Api-Key": "secret-key",
		});
		const body = JSON.parse(String(request?.init?.body)) as {
			requests: Array<{
				image: { content: string };
				features: Array<{ type: string }>;
			}>;
		};
		expect(body.requests[0]?.features).toEqual([
			{ type: "SAFE_SEARCH_DETECTION" },
		]);
		expect(body.requests[0]?.image.content).toBe(btoa("image-bytes"));
	});

	it("normalizes missing and unknown likelihoods to UNKNOWN", async () => {
		const { fetchFn } = stubFetch(() =>
			jsonResponse({
				responses: [{ safeSearchAnnotation: { adult: "LIKELY", racy: 7 } }],
			}),
		);
		const moderator = createVisionSafeSearchModerator("key", { fetchFn });

		await expect(moderator.moderateImage(IMAGE_BYTES)).resolves.toEqual({
			adult: "LIKELY",
			spoof: "UNKNOWN",
			medical: "UNKNOWN",
			violence: "UNKNOWN",
			racy: "UNKNOWN",
		});
	});

	it("marks 5xx and network failures as retryable", async () => {
		const serverError = stubFetch(() => new Response("boom", { status: 503 }));
		const moderator = createVisionSafeSearchModerator("key", {
			fetchFn: serverError.fetchFn,
		});
		await expect(moderator.moderateImage(IMAGE_BYTES)).rejects.toMatchObject({
			name: "ImageModerationRequestError",
			retryable: true,
		});

		const networkError = stubFetch(() => {
			throw new TypeError("network down");
		});
		const failing = createVisionSafeSearchModerator("key", {
			fetchFn: networkError.fetchFn,
		});
		await expect(failing.moderateImage(IMAGE_BYTES)).rejects.toSatisfy(
			(error: unknown) =>
				error instanceof ImageModerationRequestError && error.retryable,
		);
	});

	it("marks client errors as terminal", async () => {
		const { fetchFn } = stubFetch(
			() => new Response("invalid image", { status: 400 }),
		);
		const moderator = createVisionSafeSearchModerator("key", { fetchFn });

		await expect(moderator.moderateImage(IMAGE_BYTES)).rejects.toMatchObject({
			name: "ImageModerationRequestError",
			retryable: false,
		});
	});

	it("uses the gRPC code to decide per-image retries", async () => {
		const unavailable = stubFetch(() =>
			jsonResponse({
				responses: [{ error: { code: 14, message: "unavailable" } }],
			}),
		);
		const first = createVisionSafeSearchModerator("key", {
			fetchFn: unavailable.fetchFn,
		});
		await expect(first.moderateImage(IMAGE_BYTES)).rejects.toMatchObject({
			retryable: true,
		});

		const invalid = stubFetch(() =>
			jsonResponse({
				responses: [{ error: { code: 3, message: "bad image" } }],
			}),
		);
		const second = createVisionSafeSearchModerator("key", {
			fetchFn: invalid.fetchFn,
		});
		await expect(second.moderateImage(IMAGE_BYTES)).rejects.toMatchObject({
			retryable: false,
		});
	});

	it("rejects responses without a SafeSearch annotation", async () => {
		const { fetchFn } = stubFetch(() => jsonResponse({ responses: [{}] }));
		const moderator = createVisionSafeSearchModerator("key", { fetchFn });

		await expect(moderator.moderateImage(IMAGE_BYTES)).rejects.toMatchObject({
			name: "ImageModerationRequestError",
			retryable: false,
		});
	});

	it("refuses to send empty images", async () => {
		const { fetchFn, requests } = stubFetch(() => jsonResponse({}));
		const moderator = createVisionSafeSearchModerator("key", { fetchFn });

		await expect(
			moderator.moderateImage(new Uint8Array()),
		).rejects.toMatchObject({ retryable: false });
		expect(requests).toHaveLength(0);
	});
});

describe("isSafeSearchFlagged", () => {
	it("blocks adult, violence and racy at LIKELY or above only", () => {
		expect(isSafeSearchFlagged(SAFE)).toEqual([]);
		expect(
			isSafeSearchFlagged({ ...SAFE, adult: "LIKELY", racy: "VERY_LIKELY" }),
		).toEqual(["adult", "racy"]);
		expect(
			isSafeSearchFlagged({ ...SAFE, violence: "POSSIBLE", spoof: "LIKELY" }),
		).toEqual([]);
	});
});
