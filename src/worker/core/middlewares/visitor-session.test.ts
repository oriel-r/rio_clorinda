import { generateSignedCookie } from "hono/cookie";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppEnv, WorkerBindings } from "../types/env";
import {
	normalizeIpForHash,
	visitorSessionMiddleware,
	VISITOR_COOKIE_NAME,
} from "./visitor-session";

const SECRET = "unit-test-session-secret-at-least-32-chars";
const DAY_MS = 24 * 60 * 60 * 1000;

afterEach(() => {
	vi.restoreAllMocks();
});

async function signedCookieFor(uuid: string, issuedAtMs: number) {
	const serialized = await generateSignedCookie(
		VISITOR_COOKIE_NAME,
		`${uuid}.${issuedAtMs}`,
		SECRET,
	);
	return serialized.split(";")[0] ?? "";
}

function createApp() {
	const app = new Hono<AppEnv>();
	app.use("/api/*", visitorSessionMiddleware);
	app.get("/api/whoami", (c) => c.json(c.get("actor")));
	return app;
}

async function whoami(headers: Record<string, string> = {}) {
	const app = createApp();
	const env = { SESSION_SECRET: SECRET } as WorkerBindings;
	return app.fetch(
		new Request("http://example.com/api/whoami", { headers }),
		env,
	);
}

describe("normalizeIpForHash", () => {
	it("keeps IPv4 addresses", () => {
		expect(normalizeIpForHash("181.120.4.9")).toBe("181.120.4.9");
		expect(normalizeIpForHash("::ffff:181.120.4.9")).toBe("181.120.4.9");
	});

	it("collapses IPv6 addresses to their /64 network", () => {
		expect(normalizeIpForHash("2001:db8:85a3:8d3:1319:8a2e:370:7348")).toBe(
			"8193:3512:34211:2259::/64",
		);
		expect(normalizeIpForHash("2001:db8:85a3:8d3::1")).toBe(
			"8193:3512:34211:2259::/64",
		);
	});

	it("rejects garbage", () => {
		expect(normalizeIpForHash("")).toBeNull();
		expect(normalizeIpForHash("999.1.1.1")).toBeNull();
		expect(normalizeIpForHash("2001:db8:1")).toBeNull();
	});
});

describe("visitorSessionMiddleware", () => {
	it("issues a signed httpOnly cookie on first contact", async () => {
		const response = await whoami();
		const setCookie = response.headers.get("set-cookie") ?? "";
		expect(setCookie).toContain(`${VISITOR_COOKIE_NAME}=`);
		expect(setCookie).toContain("HttpOnly");
		expect(setCookie).toContain("Secure");
		expect(setCookie).toContain("SameSite=Lax");
		const actor = (await response.json()) as { sessionHash: string };
		expect(actor.sessionHash).toMatch(/^[0-9a-f]{64}$/);
	});

	it("reuses the same actor for a valid cookie", async () => {
		const first = await whoami({ "cf-connecting-ip": "181.120.4.9" });
		const firstActor = (await first.json()) as { sessionHash: string; ipHash: string | null };
		const cookie = (first.headers.get("set-cookie") ?? "").split(";")[0];
		const second = await whoami({
			cookie,
			"cf-connecting-ip": "181.120.4.9",
		});
		const secondActor = (await second.json()) as {
			sessionHash: string;
			ipHash: string | null;
		};
		expect(secondActor.sessionHash).toBe(firstActor.sessionHash);
		expect(secondActor.ipHash).toBe(firstActor.ipHash);
		expect(secondActor.ipHash).not.toBeNull();
		expect(second.headers.get("set-cookie")).toBeNull();
	});

	it("replaces a tampered cookie with a fresh actor", async () => {
		const tampered = await whoami({
			cookie: `${VISITOR_COOKIE_NAME}=forged.value`,
		});
		expect(tampered.headers.get("set-cookie")).toContain(VISITOR_COOKIE_NAME);
	});

	it("replaces expired or far-future cookies", async () => {
		const uuid = crypto.randomUUID();
		const expired = await whoami({
			cookie: await signedCookieFor(uuid, Date.now() - 91 * DAY_MS),
		});
		expect(expired.headers.get("set-cookie")).toContain(VISITOR_COOKIE_NAME);

		const future = await whoami({
			cookie: await signedCookieFor(uuid, Date.now() + 2 * 60 * 1000),
		});
		expect(future.headers.get("set-cookie")).toContain(VISITOR_COOKIE_NAME);
		const actor = (await future.json()) as { issuedAtMs: number };
		expect(Date.now() - actor.issuedAtMs).toBeLessThan(5000);
	});

	it("still emits the visitor cookie when the request ends in an error", async () => {
		const app = createApp();
		app.get("/api/fail", () => {
			throw new HTTPException(429);
		});
		app.onError((err, c) => {
			if (err instanceof HTTPException) {
				const errorResponse = err.getResponse();
				return c.newResponse(errorResponse.body, errorResponse);
			}
			return new Response("error", { status: 500 });
		});
		const response = await app.fetch(
			new Request("http://example.com/api/fail"),
			{ SESSION_SECRET: SECRET } as WorkerBindings,
		);
		expect(response.status).toBe(429);
		expect(response.headers.get("set-cookie")).toContain(VISITOR_COOKIE_NAME);
	});

	it("rejects cross-origin writes", async () => {
		const app = createApp();
		const env = { SESSION_SECRET: SECRET } as WorkerBindings;
		const response = await app.fetch(
			new Request("http://example.com/api/whoami", {
				method: "POST",
				headers: { origin: "https://evil.example" },
			}),
			env,
		);
		expect(response.status).toBe(403);
	});
});
