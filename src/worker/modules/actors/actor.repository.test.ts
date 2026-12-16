import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { HOUR_MS, MINUTE_MS } from "../../core/report-risk";
import { createDb } from "../../platform/cloudflare/db";
import { createActorRepository } from "./actor.repository";

const NOW = 1_800_000_000_000;
const repository = createActorRepository(createDb(env.DB));

afterEach(async () => {
	await env.DB.prepare("DELETE FROM actor_activity").run();
	await env.DB.prepare("DELETE FROM actor_sessions").run();
});

describe("actor repository", () => {
	it("records activity and aggregates per-kind windows for session and IP", async () => {
		const sessionHash = crypto.randomUUID().replaceAll("-", "");
		const otherSessionHash = crypto.randomUUID().replaceAll("-", "");
		const ipHash = crypto.randomUUID().replaceAll("-", "");

		const entries: Array<{
			sessionHash: string;
			ipHash: string | null;
			kind: "marker_insert" | "marker_modify";
			amount: number;
			createdAt: number;
		}> = [
			{ sessionHash, ipHash, kind: "marker_insert", amount: 1, createdAt: NOW },
			{ sessionHash, ipHash, kind: "marker_insert", amount: 2, createdAt: NOW },
			{
				sessionHash,
				ipHash,
				kind: "marker_insert",
				amount: 3,
				createdAt: NOW - 15 * MINUTE_MS,
			},
			{
				sessionHash,
				ipHash,
				kind: "marker_insert",
				amount: 4,
				createdAt: NOW - 2 * HOUR_MS,
			},
			{
				sessionHash,
				ipHash,
				kind: "marker_insert",
				amount: 5,
				createdAt: NOW - 25 * HOUR_MS,
			},
			{
				sessionHash: otherSessionHash,
				ipHash,
				kind: "marker_insert",
				amount: 7,
				createdAt: NOW - 5 * MINUTE_MS,
			},
			{
				sessionHash: otherSessionHash,
				ipHash,
				kind: "marker_modify",
				amount: 100,
				createdAt: NOW,
			},
		];

		for (const [index, entry] of entries.entries()) {
			await repository.recordActivity({
				...entry,
				firstSeenAt: NOW - index * MINUTE_MS,
				now: entry.createdAt,
			});
		}

		const counts = await repository.getWindowCounts({
			kind: "marker_insert",
			sessionHash,
			ipHash,
			now: NOW,
		});
		expect(counts).toEqual({
			session10m: 3,
			session1h: 6,
			session24h: 10,
			ip1h: 13,
			ip24h: 17,
			oldestSession24h: NOW - 2 * HOUR_MS,
			oldestIp24h: NOW - 2 * HOUR_MS,
		});

		const withoutIp = await repository.getWindowCounts({
			kind: "marker_insert",
			sessionHash,
			ipHash: null,
			now: NOW,
		});
		expect(withoutIp.ip1h).toBe(0);
		expect(withoutIp.ip24h).toBe(0);
		expect(withoutIp.oldestIp24h).toBeNull();
	});

	it("keeps exact counts under concurrent inserts", async () => {
		const sessionHash = crypto.randomUUID().replaceAll("-", "");
		const ipHash = crypto.randomUUID().replaceAll("-", "");
		await Promise.all(
			Array.from({ length: 12 }, () =>
				repository.recordActivity({
					sessionHash,
					ipHash,
					kind: "marker_insert",
					amount: 1,
					firstSeenAt: NOW,
					now: NOW,
				}),
			),
		);

		const counts = await repository.getWindowCounts({
			kind: "marker_insert",
			sessionHash,
			ipHash,
			now: NOW,
		});
		expect(counts.session10m).toBe(12);
		expect(counts.session1h).toBe(12);
		expect(counts.session24h).toBe(12);
		expect(counts.ip1h).toBe(12);
		expect(counts.ip24h).toBe(12);
	});

	it("grants and extends captcha grace without overwriting first seen", async () => {
		const sessionHash = crypto.randomUUID().replaceAll("-", "");
		await repository.recordActivity({
			sessionHash,
			ipHash: null,
			kind: "marker_insert",
			amount: 1,
			firstSeenAt: NOW - 3 * HOUR_MS,
			now: NOW,
		});

		await repository.grantCaptcha({
			sessionHash,
			firstSeenAt: NOW - 1000,
			captchaUntil: NOW + 60_000,
			now: NOW,
		});
		expect(await repository.getSessionState(sessionHash)).toEqual({
			firstSeenAt: NOW - 3 * HOUR_MS,
			captchaUntil: NOW + 60_000,
		});

		await repository.grantCaptcha({
			sessionHash,
			firstSeenAt: NOW - 1000,
			captchaUntil: NOW + 120_000,
			now: NOW + 1000,
		});
		expect(await repository.getSessionState(sessionHash)).toEqual({
			firstSeenAt: NOW - 3 * HOUR_MS,
			captchaUntil: NOW + 120_000,
		});
	});

	it("cleans up old activity and inactive sessions", async () => {
		const oldSession = crypto.randomUUID().replaceAll("-", "");
		const recentSession = crypto.randomUUID().replaceAll("-", "");
		await repository.recordActivity({
			sessionHash: oldSession,
			ipHash: null,
			kind: "marker_insert",
			amount: 1,
			firstSeenAt: NOW - 31 * 24 * HOUR_MS,
			now: NOW - 31 * 24 * HOUR_MS,
		});
		await repository.recordActivity({
			sessionHash: recentSession,
			ipHash: null,
			kind: "marker_insert",
			amount: 1,
			firstSeenAt: NOW - HOUR_MS,
			now: NOW - HOUR_MS,
		});

		await repository.cleanup(NOW);

		expect(await repository.getSessionState(oldSession)).toBeNull();
		expect(await repository.getSessionState(recentSession)).not.toBeNull();
		const counts = await repository.getWindowCounts({
			kind: "marker_insert",
			sessionHash: oldSession,
			ipHash: null,
			now: NOW,
		});
		expect(counts.session24h).toBe(0);
	});
});
