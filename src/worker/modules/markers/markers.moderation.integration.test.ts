import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SafeSearchAnnotation } from "../../platform/cloudflare/vision-safesearch";
import { createDb } from "../../platform/cloudflare/db";
import { createR2MediaStorage } from "../../platform/cloudflare/r2-storage";
import {
	MARKER_MODERATION_MESSAGE_KIND,
	type MarkerModerationMessage,
	type ModerationQueueSender,
} from "./markers.moderation";
import { createMarkersModule } from "./markers.module";
import { markerImages, markers } from "./markers.schema";

const SAFE_ANNOTATION: SafeSearchAnnotation = {
	adult: "VERY_UNLIKELY",
	spoof: "UNLIKELY",
	medical: "UNLIKELY",
	violence: "VERY_UNLIKELY",
	racy: "UNLIKELY",
};

const SESSION_HASH = "session-hash-for-moderation";
const HOUR_MS = 60 * 60 * 1000;

type VisionResponse =
	| { annotation: SafeSearchAnnotation }
	| { status: number }
	| { grpcCode: number };

function stubVision(response: VisionResponse): typeof fetch {
	return (async () => {
		if ("status" in response) {
			return new Response("vision failure", { status: response.status });
		}
		if ("grpcCode" in response) {
			return Response.json({
				responses: [{ error: { code: response.grpcCode } }],
			});
		}
		return Response.json({
			responses: [{ safeSearchAnnotation: response.annotation }],
		});
	}) as typeof fetch;
}

function buildModule(options: {
	visionResponse?: VisionResponse;
	queue?: ModerationQueueSender | null;
	now?: () => Date;
}) {
	const db = createDb(env.DB);
	const storage = createR2MediaStorage(env.MEDIA);
	const module = createMarkersModule({
		db,
		storage,
		visionApiKey: "test-vision-key",
		fetchFn: stubVision(options.visionResponse ?? { annotation: SAFE_ANNOTATION }),
		moderationQueue: options.queue ?? null,
		now: options.now,
	});
	return { db, storage, module };
}

async function putPendingObject(): Promise<{
	key: string;
	contentType: "image/webp";
}> {
	const key = `pending/${crypto.randomUUID()}.webp`;
	await env.MEDIA.put(key, "fake-webp-bytes", {
		httpMetadata: { contentType: "image/webp" },
	});
	return { key, contentType: "image/webp" };
}

async function createPhotoMarker(
	module: ReturnType<typeof buildModule>["module"],
) {
	const image = await putPendingObject();
	const marker = await module.create(
		{
			lng: -57.7,
			lat: -25.28,
			type: "calle-inundada",
			description: "Agua hasta la vereda",
			images: [image],
		},
		SESSION_HASH,
	);
	return { marker, image };
}

describe("marker image moderation", () => {
	beforeEach(async () => {
		await env.DB.prepare("DELETE FROM marker_images").run();
		await env.DB.prepare("DELETE FROM markers").run();
	});

	afterEach(async () => {
		await env.DB.prepare("DELETE FROM marker_images").run();
		await env.DB.prepare("DELETE FROM markers").run();
	});

	it("hides photo markers and their photos until moderation finishes", async () => {
		const { db, module } = buildModule({});
		const { marker, image } = await createPhotoMarker(module);

		expect(marker.moderationStatus).toBe("pending");
		expect(marker.images).toEqual([]);

		const listed = await module.list(SESSION_HASH);
		expect(listed.markers).toEqual([]);
		expect(listed.pendingModerationCount).toBe(1);

		const [stored] = await db
			.select()
			.from(markerImages)
			.where(eq(markerImages.markerId, marker.id));
		expect(stored?.key).toBe(image.key);
		await expect(
			module.getImageContent(marker.id, stored?.id ?? ""),
		).resolves.toBeNull();
	});

	it("approves clean photos, copying them to their immutable key", async () => {
		const { db, module } = buildModule({});
		const { marker, image } = await createPhotoMarker(module);

		await expect(module.moderatePendingMarker(marker.id)).resolves.toBe(
			"approved",
		);

		const [stored] = await db
			.select()
			.from(markerImages)
			.where(eq(markerImages.markerId, marker.id));
		const approvedKey = `markers/${marker.id}/${stored?.id}.webp`;
		expect(stored?.key).toBe(approvedKey);
		expect(await env.MEDIA.head(approvedKey)).not.toBeNull();
		expect(await env.MEDIA.head(image.key)).toBeNull();
		const content = await module.getImageContent(marker.id, stored?.id ?? "");
		expect(content?.image.key).toBe(approvedKey);

		const listed = await module.list(SESSION_HASH);
		expect(listed.pendingModerationCount).toBe(0);
		expect(listed.markers).toHaveLength(1);
		expect(listed.markers[0]?.moderationStatus).toBe("approved");
		expect(listed.markers[0]?.images[0]?.key).toBe(approvedKey);

		const [row] = await db
			.select()
			.from(markers)
			.where(eq(markers.id, marker.id));
		expect(row?.moderationStatus).toBe("approved");
		expect(row?.moderatedAt).not.toBeNull();
	});

	it("purges the marker and its photo when SafeSearch flags the image", async () => {
		const { db, module } = buildModule({
			visionResponse: {
				annotation: { ...SAFE_ANNOTATION, adult: "VERY_LIKELY" },
			},
		});
		const { marker, image } = await createPhotoMarker(module);

		await expect(module.moderatePendingMarker(marker.id)).resolves.toBe(
			"rejected",
		);

		expect(await env.MEDIA.head(image.key)).toBeNull();
		expect(await db.select().from(markers)).toEqual([]);
		expect(await db.select().from(markerImages)).toEqual([]);
		expect((await module.list(SESSION_HASH)).pendingModerationCount).toBe(0);
	});

	it("keeps the marker hidden and retryable when Vision is unavailable", async () => {
		const { db, module } = buildModule({ visionResponse: { status: 503 } });
		const { marker, image } = await createPhotoMarker(module);

		await expect(module.moderatePendingMarker(marker.id)).rejects.toThrow(
			/503/,
		);

		const [row] = await db
			.select()
			.from(markers)
			.where(eq(markers.id, marker.id));
		expect(row?.moderationStatus).toBe("pending");
		expect(await env.MEDIA.head(image.key)).not.toBeNull();
	});

	it("purges the marker when Vision cannot read the image", async () => {
		const { db, module } = buildModule({ visionResponse: { status: 400 } });
		const { marker, image } = await createPhotoMarker(module);

		await expect(module.moderatePendingMarker(marker.id)).resolves.toBe(
			"rejected",
		);
		expect(await env.MEDIA.head(image.key)).toBeNull();
		expect(await db.select().from(markers)).toEqual([]);
	});

	it("purges the marker when Vision reports a terminal annotation error", async () => {
		const { db, module } = buildModule({ visionResponse: { grpcCode: 3 } });
		const { marker } = await createPhotoMarker(module);

		await expect(module.moderatePendingMarker(marker.id)).resolves.toBe(
			"rejected",
		);
		expect(await db.select().from(markers)).toEqual([]);
	});

	it("skips markers that are already moderated or deleted", async () => {
		const { module } = buildModule({});
		await expect(
			module.moderatePendingMarker(crypto.randomUUID()),
		).resolves.toBe("skipped");
	});

	it("approves markers without photos immediately", async () => {
		const { module } = buildModule({});
		const marker = await module.create(
			{
				lng: -57.7,
				lat: -25.28,
				type: "arbol-caido",
				description: undefined,
				images: undefined,
			},
			SESSION_HASH,
		);
		expect(marker.moderationStatus).toBe("approved");
		expect(marker.images).toEqual([]);
	});

	it("sweeps stale markers: re-enqueues recovering ones and purges expired ones", async () => {
		const sent: MarkerModerationMessage[] = [];
		const queue: ModerationQueueSender = {
			send: async (message) => {
				sent.push(message);
			},
		};
		const reference = new Date("2026-12-16T12:00:00.000Z");
		let clock = new Date(reference.getTime() - 25 * HOUR_MS);
		const { db, module } = buildModule({
			queue,
			now: () => clock,
			visionResponse: { annotation: SAFE_ANNOTATION },
		});

		const expired = await createPhotoMarker(module);
		clock = new Date(reference.getTime() - 30 * 60 * 1000);
		const recovering = await createPhotoMarker(module);
		clock = new Date(reference.getTime() - 60 * 1000);
		const fresh = await createPhotoMarker(module);
		clock = reference;

		await expect(module.sweepPendingModeration()).resolves.toEqual({
			requeued: 1,
			purged: 1,
		});

		expect(sent).toEqual([
			{
				kind: MARKER_MODERATION_MESSAGE_KIND,
				markerId: recovering.marker.id,
			},
		]);
		expect(await env.MEDIA.head(expired.image.key)).toBeNull();
		const remaining = await db.select({ id: markers.id }).from(markers);
		expect(remaining.map((row) => row.id).sort()).toEqual(
			[recovering.marker.id, fresh.marker.id].sort(),
		);
	});
});
