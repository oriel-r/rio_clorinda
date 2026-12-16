import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApiErrorResponse } from "../../../shared/api";

const BASE = "http://example.com/api";
const IN_BOUNDS = { lng: -57.7, lat: -25.28, type: "calle-inundada" } as const;

let cookie = "";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	if (cookie) {
		headers.set("cookie", cookie);
	}
	const response = await exports.default.fetch(`${BASE}${path}`, {
		...init,
		headers,
	});
	const setCookie = response.headers.get("set-cookie");
	if (setCookie) {
		cookie = setCookie.split(";")[0] ?? cookie;
	}
	return response;
}

function jsonPost(body: unknown): RequestInit {
	return {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	};
}

async function createMarker(): Promise<Response> {
	return call("/markers", jsonPost(IN_BOUNDS));
}

function stubSiteverify(payload: unknown, status = 200) {
	vi.stubGlobal(
		"fetch",
		vi.fn(async () =>
			Response.json(payload, {
				status,
			}),
		),
	);
}

describe("markers human verification flow", () => {
	afterEach(async () => {
		vi.unstubAllGlobals();
		cookie = "";
		await env.DB.prepare("DELETE FROM actor_activity").run();
		await env.DB.prepare("DELETE FROM actor_sessions").run();
		await env.DB.prepare("DELETE FROM marker_images").run();
		await env.DB.prepare("DELETE FROM markers").run();
	});

	it("requires Turnstile after repeated inserts and allows again after verifying", async () => {
		for (let i = 0; i < 3; i += 1) {
			const created = await createMarker();
			expect(created.status).toBe(201);
		}

		const preflight = await call(
			"/markers/preflight",
			jsonPost({
				...IN_BOUNDS,
				hasPhotos: false,
			}),
		);
		expect(preflight.status).toBe(200);
		await expect(preflight.json()).resolves.toEqual({ action: "captcha" });

		const blocked = await createMarker();
		expect(blocked.status).toBe(403);
		const blockedBody = (await blocked.json()) as { code?: string };
		expect(blockedBody.code).toBe("captcha_required");

		stubSiteverify({
			success: false,
			action: "report-marker",
			hostname: "example.com",
		});
		const failed = await call(
			"/markers/human-verification",
			jsonPost({ turnstileToken: "invalid-token" }),
		);
		expect(failed.status).toBe(400);
		const failedBody = (await failed.json()) as { code?: string };
		expect(failedBody.code).toBe("captcha_failed");

		stubSiteverify({
			success: true,
			action: "report-marker",
			hostname: "example.com",
		});
		const verified = await call(
			"/markers/human-verification",
			jsonPost({ turnstileToken: "valid-token" }),
		);
		expect(verified.status).toBe(200);
		const verifiedBody = (await verified.json()) as { verifiedUntil: string };
		expect(Date.parse(verifiedBody.verifiedUntil)).toBeGreaterThan(Date.now());

		const afterGrace = await createMarker();
		expect(afterGrace.status).toBe(201);
	});

	it("allows preflight before any insert", async () => {
		const preflight = await call(
			"/markers/preflight",
			jsonPost({
				...IN_BOUNDS,
				hasPhotos: true,
			}),
		);
		expect(preflight.status).toBe(200);
		await expect(preflight.json()).resolves.toEqual({ action: "allow" });
	});

	it("rejects mismatched action or hostname from siteverify", async () => {
		stubSiteverify({
			success: true,
			action: "other-action",
			hostname: "example.com",
		});
		const wrongAction = await call(
			"/markers/human-verification",
			jsonPost({ turnstileToken: "token" }),
		);
		expect(wrongAction.status).toBe(400);

		stubSiteverify({
			success: true,
			action: "report-marker",
			hostname: "evil.example",
		});
		const wrongHost = await call(
			"/markers/human-verification",
			jsonPost({ turnstileToken: "token" }),
		);
		expect(wrongHost.status).toBe(400);
	});

	it("fails open when siteverify is unavailable", async () => {
		stubSiteverify({ error: "down" }, 503);
		const response = await call(
			"/markers/human-verification",
			jsonPost({ turnstileToken: "token" }),
		);
		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual({
			verifiedUntil: expect.any(String),
		});
	});

	it("enforces hard limits even during captcha grace", async () => {
		expect((await createMarker()).status).toBe(201);
		const session = await env.DB.prepare(
			"SELECT session_hash FROM actor_sessions LIMIT 1",
		).first<{ session_hash: string }>();
		expect(session?.session_hash).toBeTruthy();
		const now = Date.now();
		await env.DB.prepare(
			"UPDATE actor_sessions SET captcha_until = ? WHERE session_hash = ?",
		)
			.bind(now + 30 * 60 * 1000, session?.session_hash)
			.run();
		const inserts = Array.from({ length: 39 }, () =>
			env.DB.prepare(
				"INSERT INTO actor_activity (session_hash, ip_hash, kind, amount, created_at) VALUES (?, NULL, 'marker_insert', 1, ?)",
			).bind(session?.session_hash, now - 5 * 60 * 1000),
		);
		await env.DB.batch(inserts);

		const preflight = await call(
			"/markers/preflight",
			jsonPost({ ...IN_BOUNDS, hasPhotos: false }),
		);
		expect(preflight.status).toBe(200);
		const preflightBody = (await preflight.json()) as {
			action: string;
			retryAfterSeconds: number;
		};
		expect(preflightBody.action).toBe("limit");
		expect(preflightBody.retryAfterSeconds).toBeGreaterThan(0);

		const blocked = await createMarker();
		expect(blocked.status).toBe(429);
		expect(blocked.headers.get("retry-after")).toBeTruthy();
		const body = (await blocked.json<ApiErrorResponse>());
		expect(body.code).toBe("limit_reached");
		expect(body.retryAfterSeconds).toBeGreaterThan(0);
	});
});
