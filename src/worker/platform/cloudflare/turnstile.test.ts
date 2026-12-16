import { describe, expect, it, vi } from "vitest";
import {
	createTurnstileVerifier,
	isTurnstileTestSecretKey,
} from "./turnstile";

function jsonResponse(payload: unknown, status = 200): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

function createVerifier(
	fetchFn: typeof fetch,
	options: { secretKey?: string; timeoutMs?: number } = {},
) {
	return createTurnstileVerifier(options.secretKey ?? "site-secret", {
		expectedAction: "report-marker",
		timeoutMs: options.timeoutMs,
		fetchFn,
	});
}

describe("createTurnstileVerifier", () => {
	it("verifies a token with matching action and hostname", async () => {
		const fetchFn = vi.fn(async () =>
			jsonResponse({
				success: true,
				action: "report-marker",
				hostname: "clorindaenalerta.com",
			}),
		);
		const verifier = createVerifier(fetchFn as unknown as typeof fetch);

		await expect(
			verifier.verify("token-1", {
				remoteIp: "181.120.4.9",
				expectedHostname: "ClorindaEnAlerta.com",
			}),
		).resolves.toBe("verified");

		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [url, init] = fetchFn.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toContain("/turnstile/v0/siteverify");
		const body = init.body as URLSearchParams;
		expect(body.get("secret")).toBe("site-secret");
		expect(body.get("response")).toBe("token-1");
		expect(body.get("remoteip")).toBe("181.120.4.9");
	});

	it("rejects when Cloudflare reports failure", async () => {
		const verifier = createVerifier(
			vi.fn(async () =>
				jsonResponse({ success: false, action: "report-marker" }),
			) as unknown as typeof fetch,
		);

		await expect(
			verifier.verify("bad-token", { expectedHostname: "example.com" }),
		).resolves.toBe("rejected");
	});

	it("rejects action and hostname mismatches", async () => {
		const wrongAction = createVerifier(
			vi.fn(async () =>
				jsonResponse({
					success: true,
					action: "login",
					hostname: "example.com",
				}),
			) as unknown as typeof fetch,
		);
		await expect(
			wrongAction.verify("token", { expectedHostname: "example.com" }),
		).resolves.toBe("rejected");

		const wrongHost = createVerifier(
			vi.fn(async () =>
				jsonResponse({
					success: true,
					action: "report-marker",
					hostname: "evil.example",
				}),
			) as unknown as typeof fetch,
		);
		await expect(
			wrongHost.verify("token", { expectedHostname: "example.com" }),
		).resolves.toBe("rejected");

		const missingHost = createVerifier(
			vi.fn(async () =>
				jsonResponse({ success: true, action: "report-marker" }),
			) as unknown as typeof fetch,
		);
		await expect(
			missingHost.verify("token", { expectedHostname: "example.com" }),
		).resolves.toBe("rejected");
	});

	it("fails open for HTTP errors, network failures and timeouts", async () => {
		const serverError = createVerifier(
			vi.fn(async () => new Response("down", { status: 503 })) as unknown as typeof fetch,
		);
		await expect(serverError.verify("token")).resolves.toBe("unavailable");

		const networkError = createVerifier(
			vi.fn(async () => {
				throw new TypeError("network down");
			}) as unknown as typeof fetch,
		);
		await expect(networkError.verify("token")).resolves.toBe("unavailable");

		const hangingFetch = vi.fn(
			(_url: string, init?: RequestInit) =>
				new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => {
						reject(new DOMException("aborted", "AbortError"));
					});
				}),
		);
		const timeout = createVerifier(
			hangingFetch as unknown as typeof fetch,
			{ timeoutMs: 5 },
		);
		await expect(timeout.verify("token")).resolves.toBe("unavailable");
	});

	it("treats malformed responses as unavailable", async () => {
		const invalidJson = createVerifier(
			vi.fn(async () => new Response("not-json", { status: 200 })) as unknown as typeof fetch,
		);
		await expect(invalidJson.verify("token")).resolves.toBe("unavailable");

		const missingSuccess = createVerifier(
			vi.fn(async () => jsonResponse({ action: "report-marker" })) as unknown as typeof fetch,
		);
		await expect(missingSuccess.verify("token")).resolves.toBe("unavailable");
	});

	it("rejects without calling siteverify when token or secret is missing", async () => {
		const fetchFn = vi.fn();
		const verifier = createVerifier(fetchFn as unknown as typeof fetch);
		await expect(verifier.verify("")).resolves.toBe("rejected");
		expect(fetchFn).not.toHaveBeenCalled();

		const noSecretFetch = vi.fn();
		const noSecret = createVerifier(
			noSecretFetch as unknown as typeof fetch,
			{ secretKey: "" },
		);
		await expect(noSecret.verify("token")).resolves.toBe("rejected");
		expect(noSecretFetch).not.toHaveBeenCalled();
	});

	it("accepts Cloudflare test secret keys without action/hostname fields", async () => {
		expect(isTurnstileTestSecretKey("1x0000000000000000000000000000000AA")).toBe(
			true,
		);
		expect(isTurnstileTestSecretKey("not-a-test-key")).toBe(false);

		const verifier = createVerifier(
			vi.fn(async () => jsonResponse({ success: true })) as unknown as typeof fetch,
			{ secretKey: "1x0000000000000000000000000000000AA" },
		);
		await expect(
			verifier.verify("token", { expectedHostname: "example.com" }),
		).resolves.toBe("verified");
	});
});
