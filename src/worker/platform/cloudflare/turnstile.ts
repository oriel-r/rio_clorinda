const SITEVERIFY_URL =
	"https://challenges.cloudflare.com/turnstile/v0/siteverify";
const DEFAULT_TIMEOUT_MS = 5000;

const TURNSTILE_TEST_SECRET_KEYS = new Set([
	"1x0000000000000000000000000000000AA",
	"2x0000000000000000000000000000000AA",
	"3x0000000000000000000000000000000AA",
]);

export type TurnstileVerificationResult =
	| "verified"
	| "rejected"
	| "unavailable";

export interface TurnstileVerifyOptions {
	remoteIp?: string | null;
	expectedHostname?: string | null;
}

export interface TurnstileVerifier {
	verify(
		token: string,
		options?: TurnstileVerifyOptions,
	): Promise<TurnstileVerificationResult>;
}

interface SiteverifyResponse {
	success?: boolean;
	action?: string;
	hostname?: string;
	"error-codes"?: string[];
}

export function isTurnstileTestSecretKey(secretKey: string): boolean {
	return TURNSTILE_TEST_SECRET_KEYS.has(secretKey);
}

export function createTurnstileVerifier(
	secretKey: string | undefined,
	options: {
		expectedAction?: string;
		timeoutMs?: number;
		fetchFn?: typeof fetch;
	} = {},
): TurnstileVerifier {
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const isTestSecret =
		typeof secretKey === "string" && isTurnstileTestSecretKey(secretKey);

	return {
		async verify(token, verifyOptions = {}) {
			if (!secretKey || !token) {
				return "rejected";
			}
			const body = new URLSearchParams({
				secret: secretKey,
				response: token,
				idempotency_key: crypto.randomUUID(),
			});
			if (verifyOptions.remoteIp) {
				body.set("remoteip", verifyOptions.remoteIp);
			}
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), timeoutMs);
			let response: Response;
			try {
				response = await fetchFn(SITEVERIFY_URL, {
					method: "POST",
					body,
					signal: controller.signal,
				});
			} catch {
				return "unavailable";
			} finally {
				clearTimeout(timer);
			}
			if (!response.ok) {
				return "unavailable";
			}
			let result: SiteverifyResponse;
			try {
				result = (await response.json()) as SiteverifyResponse;
			} catch {
				return "unavailable";
			}
			if (!result || typeof result !== "object") {
				return "unavailable";
			}
			if (typeof result.success !== "boolean") {
				return "unavailable";
			}
			if (!result.success) {
				return "rejected";
			}
			if (isTestSecret) {
				return "verified";
			}
			if (
				options.expectedAction &&
				result.action !== options.expectedAction
			) {
				return "rejected";
			}
			const expectedHostname = verifyOptions.expectedHostname?.trim();
			if (expectedHostname) {
				if (
					!result.hostname ||
					result.hostname.trim().toLowerCase() !==
						expectedHostname.toLowerCase()
				) {
					return "rejected";
				}
			}
			return "verified";
		},
	};
}
