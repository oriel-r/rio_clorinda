import { afterEach, describe, expect, it, vi } from "vitest";
import { createActorModule } from "./actor";
import { CAPTCHA_GRACE_MS } from "./report-risk";
import type { ActorContext } from "./types/env";
import type { Database } from "../platform/cloudflare/db";

const NOW = 1_800_000_000_000;
const ACTOR: ActorContext = {
	sessionHash: "a".repeat(64),
	issuedAtMs: NOW - 1000,
	ipHash: "b".repeat(64),
};

function failingDb(): Database {
	const fail = () => {
		throw new Error("D1 unavailable");
	};
	return {
		select: fail,
		insert: fail,
		update: fail,
		delete: fail,
		batch: fail,
	} as unknown as Database;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("actor module fail-open behavior", () => {
	it("allows writes when D1 evaluation fails", async () => {
		const actor = createActorModule({
			db: failingDb(),
			turnstileSecretKey: "secret",
			now: () => NOW,
		});

		await expect(
			actor.evaluate("marker_insert", ACTOR),
		).resolves.toEqual({ action: "allow" });
	});

	it("does not throw when recording activity, granting grace or cleaning up fails", async () => {
		const actor = createActorModule({
			db: failingDb(),
			turnstileSecretKey: "secret",
			now: () => NOW,
		});

		await expect(
			actor.recordActivity("marker_insert", ACTOR),
		).resolves.toBeUndefined();
		await expect(actor.grantCaptcha(ACTOR)).resolves.toBe(
			NOW + CAPTCHA_GRACE_MS,
		);
		await expect(actor.cleanup()).resolves.toBeUndefined();
	});
});

describe("actor module human verification", () => {
	it("returns rejected when Turnstile rejects the token", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Response.json({ success: false })),
		);
		const actor = createActorModule({
			db: failingDb(),
			turnstileSecretKey: "secret",
			now: () => NOW,
		});

		await expect(
			actor.verifyHuman("token", { expectedHostname: "example.com" }),
		).resolves.toBe("rejected");
	});

	it("verifies when siteverify is unavailable but fails open", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("down", { status: 503 })),
		);
		const actor = createActorModule({
			db: failingDb(),
			turnstileSecretKey: "secret",
			now: () => NOW,
		});

		await expect(
			actor.verifyHuman("token", { expectedHostname: "example.com" }),
		).resolves.toBe("verified");
	});

	it("degrades to verified with a warning when no secret is configured", async () => {
		const fetchFn = vi.fn();
		vi.stubGlobal("fetch", fetchFn);
		const actor = createActorModule({
			db: failingDb(),
			now: () => NOW,
		});

		expect(actor.turnstileConfigured).toBe(false);
		await expect(actor.verifyHuman("token")).resolves.toBe("verified");
		expect(fetchFn).not.toHaveBeenCalled();
	});
});
