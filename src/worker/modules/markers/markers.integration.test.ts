import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "../../../shared/api";
import { MAX_IMAGE_SIZE_BYTES } from "../../../shared/media";
import {
	MAX_ACTIVE_MARKERS,
	type MarkerListResponse,
	type MarkerResponse,
} from "../../../shared/markers";
import { MARKER_MODERATION_MESSAGE_KIND } from "./markers.moderation";

const BASE = "http://example.com/api/markers";
const IN_BOUNDS = { lng: -57.7, lat: -25.28, type: "calle-inundada" } as const;

let cookie = "";

async function call(url: string, init: RequestInit = {}): Promise<Response> {
	const headers = new Headers(init.headers);
	if (cookie) {
		headers.set("cookie", cookie);
	}
	const response = await exports.default.fetch(url, { ...init, headers });
	const setCookie = response.headers.get("set-cookie");
	if (setCookie) {
		cookie = setCookie.split(";")[0] ?? cookie;
	}
	return response;
}

function post(body: unknown) {
	return call(BASE, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

function patch(id: string, body: unknown) {
	return call(`${BASE}/${id}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function list(): Promise<MarkerResponse[]> {
	const response = await call(BASE);
	return (await response.json<MarkerListResponse>()).markers;
}

async function putPendingObject(input: {
	contentType: string;
	body?: string | Uint8Array;
	extension?: string;
}): Promise<string> {
	const extension = input.extension ?? "webp";
	const key = `pending/${crypto.randomUUID()}.${extension}`;
	await env.MEDIA.put(key, input.body ?? "fake-webp-bytes", {
		httpMetadata: { contentType: input.contentType },
	});
	return key;
}

describe("markers API", () => {
	afterEach(async () => {
		cookie = "";
		await env.DB.prepare("DELETE FROM actor_activity").run();
		await env.DB.prepare("DELETE FROM actor_sessions").run();
		await env.DB.prepare("DELETE FROM marker_images").run();
		await env.DB.prepare("DELETE FROM markers").run();
	});

	it("returns an empty list initially", async () => {
		expect(await list()).toEqual([]);
	});

	it("creates a marker with type and trimmed description, and lists it", async () => {
		const response = await post({
			...IN_BOUNDS,
			description: "  Agua hasta la vereda  ",
		});
		expect(response.status).toBe(201);
		const created = await response.json<MarkerResponse>();
		expect(created).toMatchObject({
			...IN_BOUNDS,
			status: "active",
			description: "Agua hasta la vereda",
		});
		expect(await list()).toEqual([created]);
	});

	it("stores a blank description as null", async () => {
		const response = await post({ ...IN_BOUNDS, description: "   " });
		expect(response.status).toBe(201);
		expect((await response.json<MarkerResponse>()).description).toBeNull();
	});

	it("rejects unknown, missing and legacy marker types", async () => {
		for (const body of [
			{ ...IN_BOUNDS, type: "otro" },
			{ lng: IN_BOUNDS.lng, lat: IN_BOUNDS.lat },
			{ ...IN_BOUNDS, type: "sin-clasificar" },
		]) {
			expect((await post(body)).status).toBe(400);
		}
		expect(await list()).toEqual([]);
	});

	it("rejects descriptions longer than 140 characters", async () => {
		const response = await post({
			...IN_BOUNDS,
			description: "x".repeat(141),
		});
		expect(response.status).toBe(400);
		expect(await list()).toEqual([]);
	});

	it("rejects coordinates outside Clorinda bounds", async () => {
		const response = await post({ lng: 0, lat: 0 });
		expect(response.status).toBe(400);
		expect((await response.json<ApiErrorResponse>()).error).toBe(
			"Validation Error",
		);
		expect(await list()).toEqual([]);
	});

	it("rejects non-numeric coordinates", async () => {
		expect((await post({ lng: "a", lat: null })).status).toBe(400);
	});

	it("moves a marker", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		const target = { lng: -57.6, lat: -25.3 };
		const response = await patch(created.id, target);
		expect(response.status).toBe(200);
		expect(await response.json<MarkerResponse>()).toMatchObject({
			id: created.id,
			...target,
		});
	});

	it("resolves and reactivates a hazard marker through PATCH status", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();

		const resolved = await patch(created.id, { status: "resolved" });
		expect(resolved.status).toBe(200);
		expect(await resolved.json<MarkerResponse>()).toMatchObject({
			id: created.id,
			status: "resolved",
		});
		expect(await list()).toMatchObject([{ id: created.id, status: "resolved" }]);

		const reactivated = await patch(created.id, { status: "active" });
		expect(reactivated.status).toBe(200);
		expect(await reactivated.json<MarkerResponse>()).toMatchObject({
			id: created.id,
			status: "active",
		});
	});

	it("rejects status changes for non-hazard markers", async () => {
		const donation = await (
			await post({ ...IN_BOUNDS, type: "punto-de-donaciones" })
		).json<MarkerResponse>();
		const response = await patch(donation.id, { status: "resolved" });
		expect(response.status).toBe(400);
		expect(await response.json<ApiErrorResponse>()).toMatchObject({
			error: "Invalid marker status",
		});

		const legacyId = crypto.randomUUID();
		const now = new Date().toISOString();
		await env.DB.prepare(
			"INSERT INTO markers (id, type, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(legacyId, "sin-clasificar", IN_BOUNDS.lng, IN_BOUNDS.lat, now, now)
			.run();
		expect((await patch(legacyId, { status: "resolved" })).status).toBe(400);
	});

	it("returns 404 when changing the status of an unknown marker", async () => {
		const response = await patch(crypto.randomUUID(), { status: "resolved" });
		expect(response.status).toBe(404);
	});

	it("rejects empty and half-position PATCH bodies", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		expect((await patch(created.id, {})).status).toBe(400);
		expect((await patch(created.id, { lng: IN_BOUNDS.lng })).status).toBe(400);
		expect((await patch(created.id, { lat: IN_BOUNDS.lat })).status).toBe(400);
	});

	it("returns 404 when moving an unknown marker", async () => {
		const response = await patch(crypto.randomUUID(), IN_BOUNDS);
		expect(response.status).toBe(404);
	});

	it("returns 400 for a malformed id", async () => {
		expect((await patch("nope", IN_BOUNDS)).status).toBe(400);
	});

	it("soft deletes a marker and hides it afterwards", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		const response = await call(`${BASE}/${created.id}`, {
			method: "DELETE",
		});
		expect(response.status).toBe(204);
		expect(await list()).toEqual([]);

		const row = await env.DB.prepare(
			"SELECT deleted_at FROM markers WHERE id = ?",
		)
			.bind(created.id)
			.first<{ deleted_at: string | null }>();
		expect(row?.deleted_at).toEqual(expect.any(String));

		const again = await call(`${BASE}/${created.id}`, {
			method: "DELETE",
		});
		expect(again.status).toBe(404);
		expect((await patch(created.id, IN_BOUNDS)).status).toBe(404);
	});

	it("returns 409 once the active marker limit is reached", async () => {
		const now = new Date().toISOString();
		const statements = Array.from({ length: MAX_ACTIVE_MARKERS }, () =>
			env.DB.prepare(
				"INSERT INTO markers (id, type, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
			).bind(
				crypto.randomUUID(),
				IN_BOUNDS.type,
				IN_BOUNDS.lng,
				IN_BOUNDS.lat,
				now,
				now,
			),
		);
		await env.DB.batch(statements);

		const response = await post(IN_BOUNDS);
		expect(response.status).toBe(409);
		expect((await response.json<ApiErrorResponse>()).error).toBe(
			"Marker limit reached",
		);
	});

	it("creates a marker with uploaded images, copies them to final keys and lists proxy urls", async () => {
		const pendingKey = await putPendingObject({
			contentType: "image/webp",
			body: "fake-webp-bytes",
		});

		const response = await post({
			...IN_BOUNDS,
			images: [{ key: pendingKey, contentType: "image/webp" }],
		});
		expect(response.status).toBe(201);
		const created = await response.json<MarkerResponse>();

		expect(created.moderationStatus).toBe("approved");
		expect(created.images).toHaveLength(1);
		const image = created.images[0];
		expect(image).toMatchObject({
			contentType: "image/webp",
			sizeBytes: "fake-webp-bytes".length,
			sortOrder: 0,
			url: `/api/markers/${created.id}/images/${image.id}`,
		});
		expect(image.key).toMatch(
			new RegExp(`^markers/${created.id}/[0-9a-f-]+\\.webp$`),
		);
		expect(await env.MEDIA.head(image.key)).not.toBeNull();
		expect(await env.MEDIA.head(pendingKey)).toBeNull();
		expect(await list()).toEqual([created]);
	});

	it("quarantines photo markers while image moderation is configured", async () => {
		const target = env as unknown as Record<string, unknown>;
		const originalQueue = target.IMAGE_MODERATION_QUEUE;
		const sent: unknown[] = [];
		target.GOOGLE_VISION_API_KEY = "test-vision-key";
		target.IMAGE_MODERATION_QUEUE = {
			send: async (message: unknown) => {
				sent.push(message);
			},
		};
		try {
			const pendingKey = await putPendingObject({
				contentType: "image/webp",
				body: "fake-webp-bytes",
			});

			const response = await post({
				...IN_BOUNDS,
				images: [{ key: pendingKey, contentType: "image/webp" }],
			});
			expect(response.status).toBe(201);
			const created = await response.json<MarkerResponse>();
			expect(created.moderationStatus).toBe("pending");
			expect(created.images).toEqual([]);
			expect(sent).toEqual([
				{ kind: MARKER_MODERATION_MESSAGE_KIND, markerId: created.id },
			]);

			const listResponse = await call(BASE).then(
				async (result) => await result.json<MarkerListResponse>(),
			);
			expect(listResponse.markers).toEqual([]);
			expect(listResponse.pendingModerationCount).toBe(1);
			expect(await env.MEDIA.head(pendingKey)).not.toBeNull();
		} finally {
			delete target.GOOGLE_VISION_API_KEY;
			target.IMAGE_MODERATION_QUEUE = originalQueue;
		}
	});

	it("serves image content through the proxy route", async () => {
		const pendingKey = await putPendingObject({
			contentType: "image/webp",
			body: "fake-webp-bytes",
		});
		const created = await (
			await post({
				...IN_BOUNDS,
				images: [{ key: pendingKey, contentType: "image/webp" }],
			})
		).json<MarkerResponse>();
		const image = created.images[0];

		const response = await call(
			`${BASE}/${created.id}/images/${image.id}`,
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("image/webp");
		expect(
			new TextDecoder().decode(await response.arrayBuffer()),
		).toBe("fake-webp-bytes");
	});

	it("keeps image objects hidden but preserved after soft deleting the marker", async () => {
		const pendingKey = await putPendingObject({
			contentType: "image/webp",
			body: "fake-webp-bytes",
		});
		const created = await (
			await post({
				...IN_BOUNDS,
				images: [{ key: pendingKey, contentType: "image/webp" }],
			})
		).json<MarkerResponse>();
		const image = created.images[0];

		const removed = await call(`${BASE}/${created.id}`, {
			method: "DELETE",
		});
		expect(removed.status).toBe(204);
		expect(await list()).toEqual([]);

		const imageResponse = await call(
			`${BASE}/${created.id}/images/${image.id}`,
		);
		expect(imageResponse.status).toBe(404);
		expect(await env.MEDIA.head(image.key)).not.toBeNull();
	});

	it("rejects a marker with more than three images", async () => {
		const images = await Promise.all(
			Array.from({ length: 4 }, () =>
				putPendingObject({ contentType: "image/webp" }),
			),
		);
		const response = await post({
			...IN_BOUNDS,
			images: images.map((key) => ({ key, contentType: "image/webp" })),
		});
		expect(response.status).toBe(400);
		expect(await list()).toEqual([]);
	});

	it("rejects images that were never uploaded", async () => {
		const response = await post({
			...IN_BOUNDS,
			images: [
				{
					key: `pending/${crypto.randomUUID()}.webp`,
					contentType: "image/webp",
				},
			],
		});
		expect(response.status).toBe(400);
		expect((await response.json<ApiErrorResponse>()).error).toBe(
			"Invalid marker image",
		);
		expect(await list()).toEqual([]);
	});

	it("rejects uploaded objects whose stored content type does not match", async () => {
		const pendingKey = await putPendingObject({
			contentType: "text/plain",
			body: "not an image",
		});
		const response = await post({
			...IN_BOUNDS,
			images: [{ key: pendingKey, contentType: "image/webp" }],
		});
		expect(response.status).toBe(400);
		expect(await list()).toEqual([]);
	});

	it("rejects uploaded objects larger than the image size limit", async () => {
		const pendingKey = await putPendingObject({
			contentType: "image/webp",
			body: new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1),
		});
		const response = await post({
			...IN_BOUNDS,
			images: [{ key: pendingKey, contentType: "image/webp" }],
		});
		expect(response.status).toBe(400);
		expect(await list()).toEqual([]);
	});
});

describe("marker ownership", () => {
	it("only lets the creator move or delete a marker, while status stays open", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		const ownerCookie = cookie;
		expect(ownerCookie).toContain("clorinda_visitor=");

		cookie = "";
		await call(BASE);
		expect(cookie).not.toBe(ownerCookie);

		const movedByOther = await patch(created.id, {
			lng: -57.6,
			lat: -25.3,
		});
		expect(movedByOther.status).toBe(403);
		expect((await movedByOther.json<ApiErrorResponse>()).code).toBe(
			"marker_not_owned",
		);

		const deletedByOther = await call(`${BASE}/${created.id}`, {
			method: "DELETE",
		});
		expect(deletedByOther.status).toBe(403);
		expect((await deletedByOther.json<ApiErrorResponse>()).code).toBe(
			"marker_not_owned",
		);

		const statusByOther = await patch(created.id, { status: "resolved" });
		expect(statusByOther.status).toBe(200);
		expect((await statusByOther.json<MarkerResponse>()).status).toBe("resolved");

		cookie = ownerCookie;
		const movedByOwner = await patch(created.id, {
			lng: -57.6,
			lat: -25.3,
		});
		expect(movedByOwner.status).toBe(200);

		const deletedByOwner = await call(`${BASE}/${created.id}`, {
			method: "DELETE",
		});
		expect(deletedByOwner.status).toBe(204);
		expect(await list()).toEqual([]);
	});

	it("does not let anonymous visitors move or delete legacy markers without an owner", async () => {
		const legacyId = crypto.randomUUID();
		const now = new Date().toISOString();
		await env.DB.prepare(
			"INSERT INTO markers (id, type, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				legacyId,
				IN_BOUNDS.type,
				IN_BOUNDS.lng,
				IN_BOUNDS.lat,
				now,
				now,
			)
			.run();

		expect((await patch(legacyId, { lng: -57.6, lat: -25.3 })).status).toBe(
			403,
		);
		expect(
			(
				await call(`${BASE}/${legacyId}`, {
					method: "DELETE",
				})
			).status,
		).toBe(403);
		expect((await patch(legacyId, { status: "resolved" })).status).toBe(200);
	});
});

describe("image moderation queue handler", () => {
	const queue = (
		exports.default as unknown as {
			queue: (batch: MessageBatch, env: Env) => Promise<void>;
		}
	).queue;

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

	it("acknowledges messages for markers that no longer exist", async () => {
		const batch = buildBatch({
			kind: MARKER_MODERATION_MESSAGE_KIND,
			markerId: crypto.randomUUID(),
		});
		await expect(queue(batch, env)).resolves.toBeUndefined();
	});

	it("ignores messages with an unexpected shape", async () => {
		const batch = buildBatch({ kind: "unknown-kind" });
		await expect(queue(batch, env)).resolves.toBeUndefined();
	});
});

describe("media presign API", () => {
	it("returns 503 when R2 presigning is not configured in the test env", async () => {
		const response = await call(
			"http://example.com/api/media/presign",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					items: [{ contentType: "image/webp", sizeBytes: 1024 }],
				}),
			},
		);
		expect(response.status).toBe(503);
		expect((await response.json<ApiErrorResponse>()).error).toBe(
			"Media uploads unavailable",
		);
	});

	it("rejects invalid presign requests", async () => {
		const response = await call(
			"http://example.com/api/media/presign",
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					items: [{ contentType: "image/png", sizeBytes: 1024 }],
				}),
			},
		);
		expect(response.status).toBe(400);
	});
});
