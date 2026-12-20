import {
	createExecutionContext,
	createScheduledController,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type RealtimeChangeMessage,
	realtimeChangeMessageSchema,
} from "../../../shared/realtime";
import worker from "../../index";
import { createDb } from "../../platform/cloudflare/db";
import { createR2MediaStorage } from "../../platform/cloudflare/r2-storage";
import { createMarkersModule } from "../markers/markers.module";
import { MARKER_MODERATION_MESSAGE_KIND } from "../markers/markers.moderation";

const SAFE_SEARCH_ANNOTATION = {
	adult: "VERY_UNLIKELY",
	spoof: "UNLIKELY",
	medical: "UNLIKELY",
	violence: "VERY_UNLIKELY",
	racy: "UNLIKELY",
};

function createRecordingNamespace() {
	const published: RealtimeChangeMessage[] = [];
	const namespace = {
		idFromName: (name: string) => name,
		get: () => ({
			fetch: async (input: RequestInfo | URL) => {
				const request = input instanceof Request ? input : new Request(input);
				published.push(
					realtimeChangeMessageSchema.parse(await request.json()),
				);
				return new Response(null, { status: 204 });
			},
		}),
	} as unknown as DurableObjectNamespace;
	return { namespace, published };
}

function buildBatch(body: unknown): MessageBatch {
	return {
		queue: "rio-clorinda-image-moderation",
		messages: [
			{
				id: crypto.randomUUID(),
				timestamp: new Date(),
				body,
				attempts: 1,
				ack: () => undefined,
				retry: () => undefined,
			},
		],
		ackAll: () => undefined,
		retryAll: () => undefined,
	} as unknown as MessageBatch;
}

async function cleanTables(): Promise<void> {
	await env.DB.prepare("DELETE FROM actor_activity").run();
	await env.DB.prepare("DELETE FROM actor_sessions").run();
	await env.DB.prepare("DELETE FROM marker_images").run();
	await env.DB.prepare("DELETE FROM markers").run();
	await env.DB.prepare("DELETE FROM hydrometry_trend_points").run();
	await env.DB.prepare("DELETE FROM hydrometry_stations").run();
	await env.DB.prepare("DELETE FROM hydrometry_sync_runs").run();
}

afterEach(cleanTables);

describe("worker realtime publishers", () => {
	it("publishes hydrometry after cron sync and markers after purging stale pending markers", async () => {
		const createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
		await env.DB.prepare(
			`INSERT INTO markers (
				id, type, status, moderation_status, lng, lat, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		)
			.bind(
				crypto.randomUUID(),
				"calle-inundada",
				"active",
				"pending",
				-57.7,
				-25.28,
				createdAt,
				createdAt,
			)
			.run();

		const { namespace, published } = createRecordingNamespace();
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(new Response("upstream down", { status: 503 }));
		const context = createExecutionContext();
		try {
			await worker.scheduled(
				createScheduledController({
					cron: "0 * * * *",
					scheduledTime: Date.now(),
				}),
				{ ...env, REALTIME: namespace } as unknown as Env,
				context,
			);
			await waitOnExecutionContext(context);
		} finally {
			fetchSpy.mockRestore();
		}

		expect(published.map((message) => message.resource).sort()).toEqual([
			"hydrometry",
			"markers",
			"weather",
		]);
	});

	it("publishes markers after the moderation queue approves a pending marker", async () => {
		const storage = createR2MediaStorage(env.MEDIA);
		const markers = createMarkersModule({
			db: createDb(env.DB),
			storage,
			visionApiKey: "test-vision-key",
		});
		const pendingKey = `pending/${crypto.randomUUID()}.webp`;
		await env.MEDIA.put(pendingKey, "fake-webp-bytes", {
			httpMetadata: { contentType: "image/webp" },
		});
		const created = await markers.create(
			{
				lng: -57.7,
				lat: -25.28,
				type: "calle-inundada",
				description: undefined,
				images: [{ key: pendingKey, contentType: "image/webp" }],
			},
			"session-hash-for-realtime",
		);
		expect(created.moderationStatus).toBe("pending");

		const { namespace, published } = createRecordingNamespace();
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
			Response.json({
				responses: [{ safeSearchAnnotation: SAFE_SEARCH_ANNOTATION }],
			}),
		);
		const context = createExecutionContext();
		try {
			await worker.queue(
				buildBatch({
					kind: MARKER_MODERATION_MESSAGE_KIND,
					markerId: created.id,
				}),
				{
					...env,
					GOOGLE_VISION_API_KEY: "test-vision-key",
					REALTIME: namespace,
				} as unknown as Env,
				context,
			);
			await waitOnExecutionContext(context);
		} finally {
			fetchSpy.mockRestore();
		}

		expect(published).toEqual([
			expect.objectContaining({
				v: 1,
				type: "change",
				resource: "markers",
			}),
		]);
		const row = await env.DB.prepare(
			"SELECT moderation_status FROM markers WHERE id = ?",
		)
			.bind(created.id)
			.first<{ moderation_status: string }>();
		expect(row?.moderation_status).toBe("approved");
	});

	it("does not publish for skipped or unknown moderation messages", async () => {
		const { namespace, published } = createRecordingNamespace();
		const context = createExecutionContext();
		await worker.queue(
			buildBatch({
				kind: MARKER_MODERATION_MESSAGE_KIND,
				markerId: crypto.randomUUID(),
			}),
			{ ...env, REALTIME: namespace } as unknown as Env,
			context,
		);
		await worker.queue(
			buildBatch({ kind: "unknown" }),
			{ ...env, REALTIME: namespace } as unknown as Env,
			context,
		);
		await waitOnExecutionContext(context);

		expect(published).toEqual([]);
	});
});
