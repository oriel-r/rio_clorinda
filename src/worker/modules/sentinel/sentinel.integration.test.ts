import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sentinelSnapshotResponseSchema } from "../../../shared/sentinel";
import { createDb } from "../../platform/cloudflare/db";
import type { MediaStorage } from "../../platform/cloudflare/r2-storage";
import { createSentinelModule } from "./sentinel.module";
import { sentinelScans, sentinelSourceState } from "./sentinel.schema";
import type { SentinelProviderClient } from "./sources/types";

const BASE_NOW = new Date("2026-12-21T15:00:00.000Z");
const FAKE_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7]);

function createMemoryStorage(): {
	storage: MediaStorage;
	objects: Map<string, Uint8Array>;
} {
	const objects = new Map<string, Uint8Array>();
	const storage: MediaStorage = {
		async head(key) {
			const data = objects.get(key);
			return data ? { size: data.byteLength, contentType: "image/png" } : null;
		},
		async get(key) {
			const data = objects.get(key);
			if (!data) {
				return null;
			}
			return {
				size: data.byteLength,
				contentType: "image/png",
				etag: `"${key}"`,
				body: new ReadableStream({
					start(controller) {
						controller.enqueue(data);
						controller.close();
					},
				}),
			};
		},
		async put(key, body) {
			const reader = body.getReader();
			const chunks: Uint8Array[] = [];
			while (true) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				chunks.push(value);
			}
			const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
			const combined = new Uint8Array(total);
			let offset = 0;
			for (const chunk of chunks) {
				combined.set(chunk, offset);
				offset += chunk.byteLength;
			}
			objects.set(key, combined);
		},
		async delete(key) {
			objects.delete(key);
		},
	};
	return { storage, objects };
}

beforeEach(async () => {
	const db = createDb(env.DB);
	await db.delete(sentinelScans);
	await db.delete(sentinelSourceState);
});

describe("sentinel module & routes", () => {
	it("defaults to Planetary Computer when CDSE credentials are absent and prefers CDSE when configured", () => {
		const db = createDb(env.DB);
		const { storage } = createMemoryStorage();

		const defaultModule = createSentinelModule({ db, storage });
		expect(defaultModule.getProviderName()).toBe("planetary-computer");
		expect(defaultModule.isConfigured()).toBe(true);

		const cdseModule = createSentinelModule({
			db,
			storage,
			cdseClientId: "cid",
			cdseClientSecret: "csec",
		});
		expect(cdseModule.getProviderName()).toBe("cdse");
	});

	it("syncs Sentinel-2 and Sentinel-1 scenes to D1/R2, deduplicates on re-run, and prunes scans older than 60 days", async () => {
		const db = createDb(env.DB);
		const { storage, objects } = createMemoryStorage();

		const expiredKey = "sentinel/sentinel-2/s2-20260901T130000Z.png";
		objects.set(expiredKey, FAKE_PNG);
		await db.insert(sentinelScans).values({
			id: "s2-20260901T130000Z",
			sensor: "sentinel-2",
			sceneId: "OLD_S2_SCENE",
			capturedAt: "2026-09-01T13:00:00.000Z",
			cloudCoverPct: 5,
			r2Key: expiredKey,
			contentType: "image/png",
			sizeBytes: FAKE_PNG.byteLength,
			width: 1600,
			height: 1250,
			bboxWest: -57.86,
			bboxSouth: -25.4,
			bboxEast: -57.52,
			bboxNorth: -25.16,
			createdAt: "2026-09-01T14:00:00.000Z",
		});

		const provider: SentinelProviderClient = {
			providerName: "planetary-computer",
			imageWidth: 1600,
			imageHeight: 1250,
			searchCatalog: vi.fn(async (sensor) => {
				if (sensor === "sentinel-2") {
					return [
						{
							sceneId: "S2_NEW_1",
							capturedAt: "2026-12-19T13:51:00.000Z",
							cloudCoverPct: 12.5,
						},
					];
				}
				return [
					{
						sceneId: "S1_NEW_1",
						capturedAt: "2026-12-20T09:10:00.000Z",
						cloudCoverPct: null,
					},
				];
			}),
			renderWaterMaskPng: vi.fn(async () => FAKE_PNG),
		};

		const sentinel = createSentinelModule({
			db,
			storage,
			provider,
			now: () => BASE_NOW,
		});

		const firstRun = await sentinel.runScheduledSync();
		expect(firstRun?.status).toBe("ok");
		expect(firstRun?.addedCount).toBe(2);
		expect(firstRun?.prunedCount).toBe(1);
		expect(objects.has(expiredKey)).toBe(false);

		const snapshot = await sentinel.getSnapshot();
		expect(snapshot.configured).toBe(true);
		expect(snapshot.demoMode).toBe(false);
		expect(snapshot.freshestSensor).toBe("sentinel-1");
		expect(snapshot.sensors["sentinel-2"].scans).toHaveLength(1);
		expect(snapshot.sensors["sentinel-1"].scans).toHaveLength(1);

		const secondRun = await sentinel.runManualSync();
		expect(secondRun.addedCount).toBe(0);
		expect(provider.renderWaterMaskPng).toHaveBeenCalledTimes(2);
	});

	it("serves real cached snapshot and immutable PNG from R2 without hitting external networks when sources are fresh", async () => {
		const db = createDb(env.DB);
		const futureIso = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
		const nowIso = new Date().toISOString();
		const r2Key = "sentinel/sentinel-1/s1-20261219T091212Z.png";

		await env.MEDIA.put(r2Key, FAKE_PNG, {
			httpMetadata: { contentType: "image/png" },
		});
		await db.insert(sentinelSourceState).values([
			{
				sourceId: "sentinel-1",
				lastAttemptAt: nowIso,
				lastSuccessAt: nowIso,
				consecutiveFailures: 0,
				nextAttemptAt: futureIso,
				updatedAt: nowIso,
			},
			{
				sourceId: "sentinel-2",
				lastAttemptAt: nowIso,
				lastSuccessAt: nowIso,
				consecutiveFailures: 0,
				nextAttemptAt: futureIso,
				updatedAt: nowIso,
			},
		]);
		await db.insert(sentinelScans).values({
			id: "s1-20261219T091212Z",
			sensor: "sentinel-1",
			sceneId: "S1C_IW_GRDH_1SDV_20261219T091200_rtc",
			capturedAt: "2026-12-19T09:12:12.000Z",
			cloudCoverPct: null,
			r2Key,
			contentType: "image/png",
			sizeBytes: FAKE_PNG.byteLength,
			width: 1600,
			height: 1250,
			bboxWest: -57.86,
			bboxSouth: -25.4,
			bboxEast: -57.52,
			bboxNorth: -25.16,
			createdAt: nowIso,
		});

		const snapRes = await SELF.fetch("https://app.example.com/api/sentinel/snapshot");
		expect(snapRes.status).toBe(200);
		expect(snapRes.headers.get("cache-control")).toBe("no-store");
		const snap = sentinelSnapshotResponseSchema.parse(await snapRes.json());
		expect(snap.configured).toBe(true);
		expect(snap.demoMode).toBe(false);
		expect(snap.freshestSensor).toBe("sentinel-1");
		expect(snap.sensors["sentinel-1"].scans).toHaveLength(1);

		const imgRes = await SELF.fetch(
			"https://app.example.com/api/sentinel/scans/s1-20261219T091212Z/image",
		);
		expect(imgRes.status).toBe(200);
		expect(imgRes.headers.get("content-type")).toBe("image/png");
		expect(imgRes.headers.get("cache-control")).toBe(
			"public, max-age=31536000, immutable",
		);
	});

	it("protects POST /api/sentinel/sync with operator token", async () => {
		const res = await SELF.fetch("https://app.example.com/api/sentinel/sync", {
			method: "POST",
		});
		expect([401, 503]).toContain(res.status);
	});
});
