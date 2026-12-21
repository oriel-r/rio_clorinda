import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	HydrometryReading,
	HydrometrySnapshotResponse,
	HydrometryStationSnapshot,
} from "../../../shared/hydrometry";
import {
	encodeBase64Url,
	formatMarkerFollowUpNotification,
	HYDROMETRY_DISPATCH_STATE_KEY,
	NOTIFICATION_FALLBACK_STATION_ID,
	NOTIFICATION_HERO_STATION_ID,
	type PushConfigResponse,
	type PushSubscriptionResponse,
} from "../../../shared/notifications";
import app from "../../index";
import worker from "../../index";
import { createDb } from "../../platform/cloudflare/db";
import type {
	VapidConfig,
	WebPushSender,
} from "../../platform/cloudflare/web-push";
import { createMarkersModule } from "../markers/markers.module";
import { createR2MediaStorage } from "../../platform/cloudflare/r2-storage";
import { createNotificationsModule } from "./notifications.module";
import {
	PUSH_BATCH_MESSAGE_KIND,
	PUSH_SUBSCRIPTION_BATCH_SIZE,
	type PushBatchQueueMessage,
} from "./notifications.queue";
import {
	createNotificationsRepository,
	MAX_CONSECUTIVE_PUSH_FAILURES,
} from "./notifications.repository";
import { pushDispatchState, pushSubscriptions } from "./notifications.schema";

async function generateVapidPair(): Promise<VapidConfig> {
	const keyPair = (await crypto.subtle.generateKey(
		{ name: "ECDSA", namedCurve: "P-256" },
		true,
		["sign", "verify"],
	)) as CryptoKeyPair;
	const rawPublic = new Uint8Array(
		(await crypto.subtle.exportKey("raw", keyPair.publicKey)) as ArrayBuffer,
	);
	const jwk = (await crypto.subtle.exportKey(
		"jwk",
		keyPair.privateKey,
	)) as JsonWebKey;
	return {
		publicKey: encodeBase64Url(rawPublic),
		privateKey: jwk.d!,
		subject: "mailto:alerts@clorinda.example",
	};
}

function makeSubscriptionKeys() {
	const p256dh = new Uint8Array(65);
	p256dh[0] = 0x04;
	p256dh.fill(1, 1);
	const auth = new Uint8Array(16).fill(2);
	return {
		p256dh: encodeBase64Url(p256dh),
		auth: encodeBase64Url(auth),
	};
}

function buildReading(
	overrides: Partial<HydrometryReading> = {},
): HydrometryReading {
	return {
		levelMeters: 4.82,
		rawValue: 482,
		rawUnit: "cm",
		dailyDeltaMeters: 0.12,
		deltaPeriodHours: 24,
		qualityWarning: null,
		floodStatus: "normal",
		alertMarginMeters: 0.53,
		alertLevelMeters: 5.35,
		evacuationLevelMeters: 6.0,
		lowWaterLevelMeters: 1.4,
		observedAt: "2026-12-20T15:00:00.000Z",
		fetchedAt: "2026-12-20T15:05:00.000Z",
		timePrecision: "instant",
		...overrides,
	};
}

function buildStation(
	id: string,
	reading: HydrometryReading | null,
): HydrometryStationSnapshot {
	return {
		id,
		name: id,
		river: "paraguay",
		country: "AR",
		agency: "ina_alerta5",
		role: "reference",
		coordinates: [-57.65, -25.37],
		scaleSystem: "PNA_PORT_ZERO",
		isProxied: false,
		proxySourceStationId: null,
		proxyNote: null,
		reading,
		syncStatus: reading ? "ok" : "error",
		lastError: reading ? null : "unavailable",
	};
}

function buildSnapshot(
	pnaReading: HydrometryReading | null,
	satReading: HydrometryReading | null = null,
): HydrometrySnapshotResponse {
	return {
		generatedAt: "2026-12-20T15:05:00.000Z",
		lastSyncAt: "2026-12-20T15:05:00.000Z",
		lastSuccessfulSyncAt: "2026-12-20T15:05:00.000Z",
		stations: [
			buildStation(NOTIFICATION_HERO_STATION_ID, pnaReading),
			buildStation(NOTIFICATION_FALLBACK_STATION_ID, satReading),
		],
		upstreamTrends: [],
		referenceLevels: [],
	};
}

describe("notifications API routes", () => {
	afterEach(async () => {
		await env.DB.prepare("DELETE FROM push_subscriptions").run();
		await env.DB.prepare("DELETE FROM push_dispatch_state").run();
	});

	it("returns disabled config and 503 on PUT when VAPID is unconfigured", async () => {
		const configRes = await app.fetch(
			new Request("http://example.com/api/notifications/config"),
			env,
		);
		expect(configRes.status).toBe(200);
		expect(configRes.headers.get("cache-control")).toBe("no-store");
		expect(await configRes.json<PushConfigResponse>()).toEqual({
			enabled: false,
			vapidPublicKey: null,
		});

		const putRes = await app.fetch(
			new Request("http://example.com/api/notifications/subscriptions", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					endpoint: "https://fcm.googleapis.com/fcm/send/abc-1",
					keys: makeSubscriptionKeys(),
				}),
			}),
			env,
		);
		expect(putRes.status).toBe(503);
	});

	it("validates SSRF endpoints, upserts idempotently, and deletes subscriptions", async () => {
		const vapid = await generateVapidPair();
		const configuredEnv = {
			...env,
			VAPID_PUBLIC_KEY: vapid.publicKey,
			VAPID_PRIVATE_KEY: vapid.privateKey,
			VAPID_SUBJECT: vapid.subject,
		};

		const configRes = await app.fetch(
			new Request("http://example.com/api/notifications/config"),
			configuredEnv,
		);
		expect(await configRes.json<PushConfigResponse>()).toEqual({
			enabled: true,
			vapidPublicKey: vapid.publicKey,
		});

		const badEndpointRes = await app.fetch(
			new Request("http://example.com/api/notifications/subscriptions", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					endpoint: "https://127.0.0.1/push",
					keys: makeSubscriptionKeys(),
				}),
			}),
			configuredEnv,
		);
		expect(badEndpointRes.status).toBe(400);

		const endpoint = "https://fcm.googleapis.com/fcm/send/device-1";
		const firstPut = await app.fetch(
			new Request("http://example.com/api/notifications/subscriptions", {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					"User-Agent": "TestBrowser/1.0",
				},
				body: JSON.stringify({
					endpoint,
					expirationTime: null,
					keys: makeSubscriptionKeys(),
				}),
			}),
			configuredEnv,
		);
		expect(firstPut.status).toBe(200);
		expect((await firstPut.json<PushSubscriptionResponse>()).subscribed).toBe(
			true,
		);

		const secondPut = await app.fetch(
			new Request("http://example.com/api/notifications/subscriptions", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					endpoint,
					expirationTime: null,
					keys: makeSubscriptionKeys(),
				}),
			}),
			configuredEnv,
		);
		expect(secondPut.status).toBe(200);

		const db = createDb(env.DB);
		const rows = await db.select().from(pushSubscriptions);
		expect(rows).toHaveLength(1);
		expect(rows[0].endpoint).toBe(endpoint);

		const delRes = await app.fetch(
			new Request("http://example.com/api/notifications/subscriptions", {
				method: "DELETE",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ endpoint }),
			}),
			configuredEnv,
		);
		expect(delRes.status).toBe(204);
		expect(await db.select().from(pushSubscriptions)).toHaveLength(0);
	});
});

describe("notifications dispatch & queue processing", () => {
	afterEach(async () => {
		await env.DB.prepare("DELETE FROM push_subscriptions").run();
		await env.DB.prepare("DELETE FROM push_dispatch_state").run();
	});

	it("enqueues subscriptions in chunks, deduplicates unchanged observedAt, and enforces SAT cooldown", async () => {
		const vapid = await generateVapidPair();
		const db = createDb(env.DB);
		const repo = createNotificationsRepository(db);
		const totalSubs = PUSH_SUBSCRIPTION_BATCH_SIZE + 5;
		for (let i = 0; i < totalSubs; i += 1) {
			const keys = makeSubscriptionKeys();
			await repo.upsertSubscription({
				id: `sub-${String(i).padStart(3, "0")}`,
				endpoint: `https://fcm.googleapis.com/fcm/send/sub-${i}`,
				p256dh: keys.p256dh,
				auth: keys.auth,
				expirationTime: null,
				actorSessionHash: null,
				userAgent: null,
				nowIso: "2026-12-20T14:00:00.000Z",
			});
		}

		const sendBatch = vi.fn(async () => undefined);
		const send = vi.fn(async () => undefined);
		let currentMs = Date.parse("2026-12-20T15:05:00.000Z");
		const module = createNotificationsModule({
			db,
			vapid,
			queue: { send, sendBatch },
			sender: {
				send: vi.fn(async () => ({ status: "sent" as const, httpStatus: 201 })),
			},
			now: () => new Date(currentMs),
		});

		const firstSnapshot = buildSnapshot(
			buildReading({ observedAt: "2026-12-20T15:00:00.000Z" }),
		);
		const first = await module.dispatchHydrometrySnapshot(firstSnapshot);
		expect(first.dispatched).toBe(true);
		expect(first.enqueuedBatches).toBe(2);
		expect(first.enqueuedSubscriptions).toBe(totalSubs);
		expect(sendBatch).toHaveBeenCalledTimes(1);

		const second = await module.dispatchHydrometrySnapshot(firstSnapshot);
		expect(second).toMatchObject({ dispatched: false, reason: "suppressed" });

		const suspicious = await module.dispatchHydrometrySnapshot(
			buildSnapshot(
				buildReading({
					observedAt: "2026-12-20T16:00:00.000Z",
					qualityWarning: "suspicious_jump",
				}),
			),
		);
		expect(suspicious).toMatchObject({
			dispatched: false,
			reason: "suppressed",
		});

		currentMs = Date.parse("2026-12-20T15:30:00.000Z");
		const satNormal = await module.dispatchHydrometrySnapshot(
			buildSnapshot(
				null,
				buildReading({
					observedAt: "2026-12-20T15:25:00.000Z",
					floodStatus: "normal",
				}),
			),
		);
		expect(satNormal).toMatchObject({
			dispatched: false,
			reason: "suppressed",
		});

		const satAlert = await module.dispatchHydrometrySnapshot(
			buildSnapshot(
				null,
				buildReading({
					observedAt: "2026-12-20T15:25:00.000Z",
					floodStatus: "alert",
				}),
			),
		);
		expect(satAlert.dispatched).toBe(true);
		expect(satAlert.stationId).toBe(NOTIFICATION_FALLBACK_STATION_ID);
		const stateRows = await db.select().from(pushDispatchState);
		expect(stateRows).toHaveLength(1);
		expect(stateRows[0].key).toBe(HYDROMETRY_DISPATCH_STATE_KEY);
	});

	it("cleans 410 subscriptions, purges repeated failures, and re-queues only retryable IDs on partial failure", async () => {
		const vapid = await generateVapidPair();
		const db = createDb(env.DB);
		const repo = createNotificationsRepository(db);
		const keys = makeSubscriptionKeys();
		for (const id of ["sub-sent", "sub-gone", "sub-retry", "sub-fail"]) {
			await repo.upsertSubscription({
				id,
				endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
				p256dh: keys.p256dh,
				auth: keys.auth,
				expirationTime: null,
				actorSessionHash: null,
				userAgent: null,
				nowIso: "2026-12-20T14:00:00.000Z",
			});
		}
		// Pre-seed sub-fail to one step below permanent purge threshold
		await env.DB.prepare(
			"UPDATE push_subscriptions SET consecutive_failures = ? WHERE id = ?",
		)
			.bind(MAX_CONSECUTIVE_PUSH_FAILURES - 1, "sub-fail")
			.run();

		const sender: WebPushSender = {
			send: vi.fn(async (target) => {
				if (target.endpoint.endsWith("sub-sent")) {
					return { status: "sent" as const, httpStatus: 201 };
				}
				if (target.endpoint.endsWith("sub-gone")) {
					return { status: "gone" as const, httpStatus: 410 };
				}
				if (target.endpoint.endsWith("sub-retry")) {
					return {
						status: "retryable" as const,
						httpStatus: 503,
						message: "temp error",
					};
				}
				return {
					status: "failed" as const,
					httpStatus: 400,
					message: "bad request",
				};
			}),
		};
		const requeued: PushBatchQueueMessage[] = [];
		const module = createNotificationsModule({
			db,
			vapid,
			sender,
			queue: {
				send: async (message) => {
					requeued.push(message);
				},
				sendBatch: async () => undefined,
			},
			now: () => new Date("2026-12-20T15:10:00.000Z"),
		});

		const result = await module.processPushBatch({
			kind: PUSH_BATCH_MESSAGE_KIND,
			subscriptionIds: ["sub-sent", "sub-gone", "sub-retry", "sub-fail"],
			attempt: 0,
			payload: {
				type: "hydrometry-reading",
				stationId: NOTIFICATION_HERO_STATION_ID,
				stationName: "Puerto Pilcomayo · PNA",
				isFallback: false,
				levelMeters: 4.82,
				dailyDeltaMeters: 0.12,
				deltaPeriodHours: 24,
				floodStatus: "normal",
				observedAt: "2026-12-20T15:00:00.000Z",
				timePrecision: "instant",
				title: "Puerto Pilcomayo: 4.82 m",
				body: "+0.12 m en 24 h · Normal · 20 dic · 12:00",
				tag: "hydrometry-puerto-pilcomayo",
				url: "/?station=ina-puerto-pilcomayo-pna",
			},
		});

		expect(result).toEqual({
			outcome: "partial_requeued",
			sent: 1,
			gone: 1,
			failed: 1,
			retryable: 1,
			purged: 2,
		});
		expect(requeued).toHaveLength(1);
		expect(requeued[0].subscriptionIds).toEqual(["sub-retry"]);
		expect(requeued[0].attempt).toBe(1);

		const remaining = await db.select().from(pushSubscriptions);
		expect(remaining.map((row) => row.id).sort()).toEqual([
			"sub-retry",
			"sub-sent",
		]);
		const sentRow = remaining.find((row) => row.id === "sub-sent");
		expect(sentRow?.lastNotifiedAt).toBe("2026-12-20T15:10:00.000Z");
	});

	it("routes push batch messages cleanly through worker.queue()", async () => {
		const ack = vi.fn();
		const retry = vi.fn();
		const batch = {
			queue: "rio-clorinda-push-notifications",
			messages: [
				{
					id: "msg-1",
					timestamp: new Date(),
					attempts: 1,
					body: {
						kind: PUSH_BATCH_MESSAGE_KIND,
						subscriptionIds: ["missing-id"],
						attempt: 0,
						payload: {
							type: "hydrometry-reading",
							stationId: NOTIFICATION_HERO_STATION_ID,
							stationName: "Puerto Pilcomayo · PNA",
							isFallback: false,
							levelMeters: 4.82,
							dailyDeltaMeters: null,
							deltaPeriodHours: null,
							floodStatus: "normal",
							observedAt: "2026-12-20T15:00:00.000Z",
							timePrecision: "instant",
							title: "Puerto Pilcomayo: 4.82 m",
							body: "Normal · 20 dic · 12:00",
							tag: "hydrometry-puerto-pilcomayo",
							url: "/?station=ina-puerto-pilcomayo-pna",
						},
					},
					ack,
					retry,
				},
			],
			ackAll: vi.fn(),
			retryAll: vi.fn(),
		} as unknown as MessageBatch;

		await worker.queue(batch, env, {
			waitUntil: vi.fn(),
			passThroughOnException: vi.fn(),
			props: {},
		} as unknown as ExecutionContext);

		expect(ack).toHaveBeenCalledTimes(1);
		expect(retry).not.toHaveBeenCalled();
	});
});

describe("marker follow-up push dispatch & queue processing", () => {
	afterEach(async () => {
		await env.DB.prepare("DELETE FROM push_subscriptions").run();
		await env.DB.prepare("DELETE FROM push_dispatch_state").run();
		await env.DB.prepare("DELETE FROM marker_resolution_reviews").run();
		await env.DB.prepare("DELETE FROM marker_images").run();
		await env.DB.prepare("DELETE FROM markers").run();
	});

	it("enforces quiet hours, subscription opt-out, per-actor cooldown, and progressive 24h/+48h/+72h schedule", async () => {
		const vapid = await generateVapidPair();
		const db = createDb(env.DB);
		const notifRepo = createNotificationsRepository(db);
		const keys = makeSubscriptionKeys();

		const actorA = "session-hash-actor-a";
		const actorB = "session-hash-actor-b";
		const actorC = "session-hash-actor-c";

		await notifRepo.upsertSubscription({
			id: "sub-actor-a",
			endpoint: "https://fcm.googleapis.com/fcm/send/actor-a",
			p256dh: keys.p256dh,
			auth: keys.auth,
			expirationTime: null,
			actorSessionHash: actorA,
			userAgent: null,
			markerFollowUpsEnabled: true,
			nowIso: "2026-12-20T12:00:00.000Z",
		});
		await notifRepo.upsertSubscription({
			id: "sub-actor-b-off",
			endpoint: "https://fcm.googleapis.com/fcm/send/actor-b",
			p256dh: keys.p256dh,
			auth: keys.auth,
			expirationTime: null,
			actorSessionHash: actorB,
			userAgent: null,
			markerFollowUpsEnabled: false,
			nowIso: "2026-12-20T12:00:00.000Z",
		});

		let currentMs = Date.parse("2026-12-20T15:00:00.000Z"); // 12:00 ART
		const markers = createMarkersModule({
			db,
			storage: createR2MediaStorage(env.MEDIA),
			now: () => new Date(currentMs),
		});

		const m1 = await markers.create(
			{
				lng: -57.7,
				lat: -25.28,
				type: "calle-inundada",
				description: "Agua en la calle",
				images: undefined,
			},
			actorA,
		);
		await markers.create(
			{
				lng: -57.71,
				lat: -25.29,
				type: "arbol-caido",
				description: undefined,
				images: undefined,
			},
			actorA,
		);
		await markers.create(
			{
				lng: -57.72,
				lat: -25.3,
				type: "poste-caido",
				description: undefined,
				images: undefined,
			},
			actorB,
		);
		const unsubMarker = await markers.create(
			{
				lng: -57.73,
				lat: -25.31,
				type: "punto-de-donaciones",
				description: undefined,
				images: undefined,
				contactPhone: "+5493718562269",
				donationCategories: ["alimentos"],
			},
			actorC,
		);

		const enqueued: PushBatchQueueMessage[] = [];
		const sendBatch = vi.fn(
			async (messages: Array<{ body: PushBatchQueueMessage }>) => {
				for (const message of messages) {
					enqueued.push(message.body);
				}
			},
		);
		const makeNotifications = () =>
			createNotificationsModule({
				db,
				vapid,
				queue: { send: vi.fn(), sendBatch },
				sender: {
					send: vi.fn(async () => ({ status: "sent" as const, httpStatus: 201 })),
				},
				now: () => new Date(currentMs),
			});

		// Advance 25h to 16:00 UTC (13:00 ART) next day
		currentMs = Date.parse("2026-12-21T02:00:00.000Z"); // 23:00 ART (quiet hours)
		const quietResult = await makeNotifications().dispatchMarkerFollowUps(
			await markers.listDueFollowUpCandidates(),
			(candidate, nowIso) =>
				markers.claimFollowUpDispatch(
					candidate.id,
					candidate.followUpCount,
					nowIso,
				),
		);
		expect(quietResult.skippedReason).toBe("quiet_hours");
		expect(sendBatch).not.toHaveBeenCalled();

		// 1st follow-up: 2026-12-21T15:00:00Z (12:00 ART)
		currentMs = Date.parse("2026-12-21T15:00:00.000Z");
		const first = await makeNotifications().dispatchMarkerFollowUps(
			await markers.listDueFollowUpCandidates(),
			(candidate, nowIso) =>
				markers.claimFollowUpDispatch(
					candidate.id,
					candidate.followUpCount,
					nowIso,
				),
		);
		expect(first).toEqual({
			dispatchedMarkers: 1,
			enqueuedBatches: 1,
			enqueuedSubscriptions: 1,
		});
		expect(enqueued[0].subscriptionIds).toEqual(["sub-actor-a"]);
		expect(enqueued[0].payload.type).toBe("marker-follow-up");
		if (enqueued[0].payload.type === "marker-follow-up") {
			expect(enqueued[0].payload.markerId).toBe(m1.id);
			expect(enqueued[0].payload.followUpNumber).toBe(1);
		}

		// Unsubscribed creator marker must NOT be claimed/incremented
		const unsubRow = await env.DB.prepare(
			"SELECT follow_up_count FROM markers WHERE id = ?",
		)
			.bind(unsubMarker.id)
			.first<{ follow_up_count: number }>();
		expect(unsubRow?.follow_up_count).toBe(0);

		// Immediate second run: actorA is in 20h cooldown
		currentMs = Date.parse("2026-12-21T16:00:00.000Z");
		const duringCooldown = await makeNotifications().dispatchMarkerFollowUps(
			await markers.listDueFollowUpCandidates(),
			(candidate, nowIso) =>
				markers.claimFollowUpDispatch(
					candidate.id,
					candidate.followUpCount,
					nowIso,
				),
		);
		expect(duringCooldown.dispatchedMarkers).toBe(0);

		// 2nd follow-up (+48h after 1st)
		await env.DB.prepare(
			"UPDATE markers SET next_follow_up_at = ? WHERE id = ?",
		)
			.bind("2026-12-23T15:00:00.000Z", m1.id)
			.run();
		await env.DB.prepare("DELETE FROM markers WHERE id != ? AND id != ?")
			.bind(m1.id, unsubMarker.id)
			.run();
		currentMs = Date.parse("2026-12-23T15:00:00.000Z");
		const second = await makeNotifications().dispatchMarkerFollowUps(
			await markers.listDueFollowUpCandidates(),
			(candidate, nowIso) =>
				markers.claimFollowUpDispatch(
					candidate.id,
					candidate.followUpCount,
					nowIso,
				),
		);
		expect(second.dispatchedMarkers).toBe(1);

		// 3rd follow-up (+72h after 2nd) clears next_follow_up_at to null
		currentMs = Date.parse("2026-12-26T15:00:00.000Z");
		const third = await makeNotifications().dispatchMarkerFollowUps(
			await markers.listDueFollowUpCandidates(),
			(candidate, nowIso) =>
				markers.claimFollowUpDispatch(
					candidate.id,
					candidate.followUpCount,
					nowIso,
				),
		);
		expect(third.dispatchedMarkers).toBe(1);
		const finished = await env.DB.prepare(
			"SELECT follow_up_count, next_follow_up_at FROM markers WHERE id = ?",
		)
			.bind(m1.id)
			.first<{ follow_up_count: number; next_follow_up_at: string | null }>();
		expect(finished).toEqual({
			follow_up_count: 3,
			next_follow_up_at: null,
		});
	});

	it("preserves markerFollowUpsEnabled when an older client omits the field on upsert", async () => {
		const vapid = await generateVapidPair();
		const configuredEnv = {
			...env,
			VAPID_PUBLIC_KEY: vapid.publicKey,
			VAPID_PRIVATE_KEY: vapid.privateKey,
			VAPID_SUBJECT: vapid.subject,
		};
		const endpoint = "https://fcm.googleapis.com/fcm/send/pref-device";
		await app.fetch(
			new Request("http://example.com/api/notifications/subscriptions", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					endpoint,
					keys: makeSubscriptionKeys(),
					markerFollowUpsEnabled: false,
				}),
			}),
			configuredEnv,
		);
		await app.fetch(
			new Request("http://example.com/api/notifications/subscriptions", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					endpoint,
					keys: makeSubscriptionKeys(),
				}),
			}),
			configuredEnv,
		);

		const db = createDb(env.DB);
		const rows = await db.select().from(pushSubscriptions);
		expect(rows).toHaveLength(1);
		expect(rows[0].markerFollowUpsEnabled).toBe(false);
	});

	it("routes marker follow-up push batch messages cleanly through worker.queue()", async () => {
		const ack = vi.fn();
		const retry = vi.fn();
		const payload = formatMarkerFollowUpNotification({
			markerId: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
			markerType: "calle-inundada",
			description: "Agua alta",
			followUpNumber: 1,
		});
		const batch = {
			queue: "rio-clorinda-push-notifications",
			messages: [
				{
					id: "msg-fu-1",
					timestamp: new Date(),
					attempts: 1,
					body: {
						kind: PUSH_BATCH_MESSAGE_KIND,
						subscriptionIds: ["missing-id"],
						attempt: 0,
						payload,
					},
					ack,
					retry,
				},
			],
			ackAll: vi.fn(),
			retryAll: vi.fn(),
		} as unknown as MessageBatch;

		await worker.queue(batch, env, {
			waitUntil: vi.fn(),
			passThroughOnException: vi.fn(),
			props: {},
		} as unknown as ExecutionContext);

		expect(ack).toHaveBeenCalledTimes(1);
		expect(retry).not.toHaveBeenCalled();
	});
});
