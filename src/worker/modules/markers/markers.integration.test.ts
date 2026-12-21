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
		await env.DB.prepare("DELETE FROM marker_resolution_reviews").run();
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

	it("rejects direct status updates through PATCH", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		const resolved = await patch(created.id, { status: "resolved" });
		expect(resolved.status).toBe(400);
		expect(await list()).toMatchObject([{ id: created.id, status: "active" }]);
	});

	it("submits a resolution photo for each hazard type, stores it privately, and locks the marker in pending_review", async () => {
		for (const type of [
			"calle-inundada",
			"arbol-caido",
			"poste-caido",
		] as const) {
			cookie = "";
			const created = await (
				await post({ ...IN_BOUNDS, type })
			).json<MarkerResponse>();
			const ownerCookie = cookie;

			cookie = "";
			const pendingKey = await putPendingObject({
				contentType: "image/webp",
				body: "proof-webp-bytes",
			});
			const response = await call(`${BASE}/${created.id}/resolution`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					image: { key: pendingKey, contentType: "image/webp" },
				}),
			});
			expect(response.status).toBe(200);
			const updated = await response.json<MarkerResponse>();
			expect(updated).toMatchObject({
				id: created.id,
				type,
				status: "pending_review",
				images: [],
			});
			expect(await list()).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						id: created.id,
						status: "pending_review",
						images: [],
					}),
				]),
			);
			expect(await env.MEDIA.head(pendingKey)).toBeNull();

			const reviewRow = await env.DB.prepare(
				"SELECT id, marker_id, image_key, content_type, size_bytes, submitted_by_session_hash FROM marker_resolution_reviews WHERE marker_id = ?",
			)
				.bind(created.id)
				.first<{
					id: string;
					marker_id: string;
					image_key: string;
					content_type: string;
					size_bytes: number;
					submitted_by_session_hash: string | null;
				}>();
			expect(reviewRow).not.toBeNull();
			expect(reviewRow?.image_key).toMatch(
				new RegExp(`^resolution-reviews/${created.id}/[0-9a-f-]+\\.webp$`),
			);
			expect(reviewRow?.content_type).toBe("image/webp");
			expect(reviewRow?.size_bytes).toBe("proof-webp-bytes".length);
			expect(reviewRow?.submitted_by_session_hash).toEqual(expect.any(String));
			expect(await env.MEDIA.head(reviewRow!.image_key)).not.toBeNull();

			const duplicateKey = await putPendingObject({
				contentType: "image/webp",
				body: "duplicate-proof",
			});
			const duplicate = await call(`${BASE}/${created.id}/resolution`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					image: { key: duplicateKey, contentType: "image/webp" },
				}),
			});
			expect(duplicate.status).toBe(409);
			expect((await duplicate.json<ApiErrorResponse>()).code).toBe(
				"marker_in_review",
			);

			cookie = ownerCookie;
			const moveBlocked = await patch(created.id, {
				lng: -57.6,
				lat: -25.3,
			});
			expect(moveBlocked.status).toBe(409);
			expect((await moveBlocked.json<ApiErrorResponse>()).code).toBe(
				"marker_in_review",
			);

			const deleteBlocked = await call(`${BASE}/${created.id}`, {
				method: "DELETE",
			});
			expect(deleteBlocked.status).toBe(409);
			expect((await deleteBlocked.json<ApiErrorResponse>()).code).toBe(
				"marker_in_review",
			);
		}
	});

	it("creates and lists donation points with normalized phone and categories", async () => {
		const response = await post({
			...IN_BOUNDS,
			type: "punto-de-donaciones",
			description: "Lunes a viernes de 9 a 18",
			contactPhone: "03718 15-562269",
			donationCategories: ["alimentos", "alimentos", "agua-potable"],
		});
		expect(response.status).toBe(201);
		const created = await response.json<MarkerResponse>();
		expect(created).toMatchObject({
			type: "punto-de-donaciones",
			description: "Lunes a viernes de 9 a 18",
			contactPhone: "+5493718562269",
			donationCategories: ["alimentos", "agua-potable"],
			images: [],
		});
		expect(await list()).toEqual([created]);
	});

	it("rejects invalid donation payloads and donation fields on hazard markers", async () => {
		const pendingKey = await putPendingObject({ contentType: "image/webp" });
		for (const body of [
			{ ...IN_BOUNDS, type: "punto-de-donaciones" },
			{
				...IN_BOUNDS,
				type: "punto-de-donaciones",
				contactPhone: "1234",
				donationCategories: ["alimentos"],
			},
			{
				...IN_BOUNDS,
				type: "punto-de-donaciones",
				contactPhone: "3718 562269",
			},
			{
				...IN_BOUNDS,
				type: "punto-de-donaciones",
				contactPhone: "3718 562269",
				donationCategories: ["alimentos"],
				images: [{ key: pendingKey, contentType: "image/webp" }],
			},
			{
				...IN_BOUNDS,
				type: "calle-inundada",
				contactPhone: "3718 562269",
			},
			{
				...IN_BOUNDS,
				type: "arbol-caido",
				donationCategories: ["alimentos"],
			},
		]) {
			expect((await post(body)).status).toBe(400);
		}
	});

	it("lists legacy donation points with null phone and empty categories", async () => {
		const legacyId = crypto.randomUUID();
		const now = new Date().toISOString();
		await env.DB.prepare(
			"INSERT INTO markers (id, type, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
		)
			.bind(
				legacyId,
				"punto-de-donaciones",
				IN_BOUNDS.lng,
				IN_BOUNDS.lat,
				now,
				now,
			)
			.run();
		const markers = await list();
		expect(markers).toHaveLength(1);
		expect(markers[0]).toMatchObject({
			id: legacyId,
			type: "punto-de-donaciones",
			contactPhone: null,
			donationCategories: [],
		});
	});

	it("rejects resolution submissions for non-hazard markers", async () => {
		const donation = await (
			await post({
				...IN_BOUNDS,
				type: "punto-de-donaciones",
				contactPhone: "3718 562269",
				donationCategories: ["alimentos"],
			})
		).json<MarkerResponse>();
		const pendingKey = await putPendingObject({ contentType: "image/webp" });
		const response = await call(`${BASE}/${donation.id}/resolution`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				image: { key: pendingKey, contentType: "image/webp" },
			}),
		});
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
		expect(
			(
				await call(`${BASE}/${legacyId}/resolution`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						image: { key: pendingKey, contentType: "image/webp" },
					}),
				})
			).status,
		).toBe(400);
	});

	it("rejects missing, unuploaded, oversized or wrong-type resolution photos", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();

		expect(
			(
				await call(`${BASE}/${created.id}/resolution`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({}),
				})
			).status,
		).toBe(400);

		expect(
			(
				await call(`${BASE}/${created.id}/resolution`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						image: {
							key: `pending/${crypto.randomUUID()}.webp`,
							contentType: "image/webp",
						},
					}),
				})
			).status,
		).toBe(400);

		const wrongTypeKey = await putPendingObject({
			contentType: "text/plain",
			body: "not an image",
		});
		expect(
			(
				await call(`${BASE}/${created.id}/resolution`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						image: { key: wrongTypeKey, contentType: "image/webp" },
					}),
				})
			).status,
		).toBe(400);

		const oversizedKey = await putPendingObject({
			contentType: "image/webp",
			body: new Uint8Array(MAX_IMAGE_SIZE_BYTES + 1),
		});
		expect(
			(
				await call(`${BASE}/${created.id}/resolution`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						image: { key: oversizedKey, contentType: "image/webp" },
					}),
				})
			).status,
		).toBe(400);
	});

	it("returns 404 when resolving unknown, soft-deleted, or moderation-pending markers", async () => {
		const pendingKey = await putPendingObject({ contentType: "image/webp" });
		const unknown = await call(`${BASE}/${crypto.randomUUID()}/resolution`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				image: { key: pendingKey, contentType: "image/webp" },
			}),
		});
		expect(unknown.status).toBe(404);

		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		await call(`${BASE}/${created.id}`, { method: "DELETE" });
		const deleted = await call(`${BASE}/${created.id}/resolution`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				image: { key: pendingKey, contentType: "image/webp" },
			}),
		});
		expect(deleted.status).toBe(404);

		const moderationId = crypto.randomUUID();
		const now = new Date().toISOString();
		await env.DB.prepare(
			"INSERT INTO markers (id, type, status, moderation_status, lng, lat, created_at, updated_at) VALUES (?, ?, 'active', 'pending', ?, ?, ?, ?)",
		)
			.bind(moderationId, IN_BOUNDS.type, IN_BOUNDS.lng, IN_BOUNDS.lat, now, now)
			.run();
		const moderationPending = await call(`${BASE}/${moderationId}/resolution`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				image: { key: pendingKey, contentType: "image/webp" },
			}),
		});
		expect(moderationPending.status).toBe(404);
	});

	it("rejects resolution submissions when a marker is already resolved", async () => {
		const resolvedId = crypto.randomUUID();
		const now = new Date().toISOString();
		await env.DB.prepare(
			"INSERT INTO markers (id, type, status, lng, lat, created_at, updated_at) VALUES (?, ?, 'resolved', ?, ?, ?, ?)",
		)
			.bind(resolvedId, IN_BOUNDS.type, IN_BOUNDS.lng, IN_BOUNDS.lat, now, now)
			.run();
		const pendingKey = await putPendingObject({ contentType: "image/webp" });
		const response = await call(`${BASE}/${resolvedId}/resolution`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				image: { key: pendingKey, contentType: "image/webp" },
			}),
		});
		expect(response.status).toBe(409);
		expect((await response.json<ApiErrorResponse>()).code).toBe(
			"marker_in_review",
		);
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

	it("returns 409 once the active marker limit is reached including pending_review markers", async () => {
		const now = new Date().toISOString();
		const statements = Array.from({ length: MAX_ACTIVE_MARKERS }, (_, index) =>
			env.DB.prepare(
				"INSERT INTO markers (id, type, status, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
			).bind(
				crypto.randomUUID(),
				IN_BOUNDS.type,
				index === 0 ? "pending_review" : "active",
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
	it("only lets the creator move or delete an active marker, while resolution submission stays open", async () => {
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

		cookie = ownerCookie;
		const second = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		cookie = "";
		const pendingKey = await putPendingObject({ contentType: "image/webp" });
		const resolvedByOther = await call(`${BASE}/${second.id}/resolution`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				image: { key: pendingKey, contentType: "image/webp" },
			}),
		});
		expect(resolvedByOther.status).toBe(200);
		expect((await resolvedByOther.json<MarkerResponse>()).status).toBe(
			"pending_review",
		);
	});

	it("does not let anonymous visitors move or delete legacy markers without an owner, but allows resolution submission", async () => {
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
		const pendingKey = await putPendingObject({ contentType: "image/webp" });
		expect(
			(
				await call(`${BASE}/${legacyId}/resolution`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						image: { key: pendingKey, contentType: "image/webp" },
					}),
				})
			).status,
		).toBe(200);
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

describe("marker follow-up lifecycle API", () => {
	afterEach(async () => {
		cookie = "";
		await env.DB.prepare("DELETE FROM actor_activity").run();
		await env.DB.prepare("DELETE FROM actor_sessions").run();
		await env.DB.prepare("DELETE FROM marker_resolution_reviews").run();
		await env.DB.prepare("DELETE FROM marker_images").run();
		await env.DB.prepare("DELETE FROM markers").run();
	});

	it("initializes next_follow_up_at on create and exposes isOwner/followUpPending per actor", async () => {
		const createdRes = await post({
			...IN_BOUNDS,
			description: "Esquina inundada",
		});
		expect(createdRes.status).toBe(201);
		const created = await createdRes.json<MarkerResponse>();
		expect(created.isOwner).toBe(true);
		expect(created.followUpPending).toBe(false);
		expect(created.followUpMuted).toBe(false);
		expect(created.lastConfirmedActiveAt).toBeNull();

		const stored = await env.DB.prepare(
			"SELECT next_follow_up_at, follow_up_count FROM markers WHERE id = ?",
		)
			.bind(created.id)
			.first<{ next_follow_up_at: string | null; follow_up_count: number }>();
		expect(stored?.follow_up_count).toBe(0);
		expect(stored?.next_follow_up_at).toBeTruthy();

		const pastIso = new Date(Date.now() - 60_000).toISOString();
		await env.DB.prepare(
			"UPDATE markers SET next_follow_up_at = ? WHERE id = ?",
		)
			.bind(pastIso, created.id)
			.run();

		const ownerList = await list();
		expect(ownerList.find((m) => m.id === created.id)?.followUpPending).toBe(
			true,
		);

		const ownerCookie = cookie;
		cookie = "";
		const otherList = await list();
		const otherView = otherList.find((m) => m.id === created.id);
		expect(otherView?.isOwner).toBe(false);
		expect(otherView?.followUpPending).toBe(false);

		const forbidden = await call(`${BASE}/${created.id}/follow-up`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ action: "still_active" }),
		});
		expect(forbidden.status).toBe(403);

		cookie = ownerCookie;
		const confirmRes = await call(`${BASE}/${created.id}/follow-up`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ action: "still_active" }),
		});
		expect(confirmRes.status).toBe(200);
		const confirmed = await confirmRes.json<MarkerResponse>();
		expect(confirmed.followUpPending).toBe(false);
		expect(confirmed.lastConfirmedActiveAt).toBeTruthy();

		const afterConfirm = await env.DB.prepare(
			"SELECT next_follow_up_at, follow_up_count FROM markers WHERE id = ?",
		)
			.bind(created.id)
			.first<{ next_follow_up_at: string | null; follow_up_count: number }>();
		expect(afterConfirm?.follow_up_count).toBe(1);
		expect(
			afterConfirm?.next_follow_up_at
				? Date.parse(afterConfirm.next_follow_up_at) > Date.now()
				: false,
		).toBe(true);

		const muteRes = await call(`${BASE}/${created.id}/follow-up`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ action: "mute" }),
		});
		expect(muteRes.status).toBe(200);
		const muted = await muteRes.json<MarkerResponse>();
		expect(muted.followUpMuted).toBe(true);
		expect(muted.followUpPending).toBe(false);

		const afterMute = await env.DB.prepare(
			"SELECT next_follow_up_at, follow_up_muted_at FROM markers WHERE id = ?",
		)
			.bind(created.id)
			.first<{
				next_follow_up_at: string | null;
				follow_up_muted_at: string | null;
			}>();
		expect(afterMute?.next_follow_up_at).toBeNull();
		expect(afterMute?.follow_up_muted_at).toBeTruthy();
	});

	it("clears next_follow_up_at and rejects follow-up response on pending_review or deleted markers", async () => {
		const createdRes = await post({ ...IN_BOUNDS });
		const created = await createdRes.json<MarkerResponse>();
		const pendingKey = await putPendingObject({ contentType: "image/webp" });

		const resRes = await call(`${BASE}/${created.id}/resolution`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				image: { key: pendingKey, contentType: "image/webp" },
			}),
		});
		expect(resRes.status).toBe(200);

		const stored = await env.DB.prepare(
			"SELECT next_follow_up_at FROM markers WHERE id = ?",
		)
			.bind(created.id)
			.first<{ next_follow_up_at: string | null }>();
		expect(stored?.next_follow_up_at).toBeNull();

		const conflict = await call(`${BASE}/${created.id}/follow-up`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ action: "still_active" }),
		});
		expect(conflict.status).toBe(409);

		const secondRes = await post({
			...IN_BOUNDS,
			type: "punto-de-donaciones",
			contactPhone: "3718 562269",
			donationCategories: ["alimentos"],
		});
		const second = await secondRes.json<MarkerResponse>();
		const delRes = await call(`${BASE}/${second.id}`, { method: "DELETE" });
		expect(delRes.status).toBe(204);
		const deletedRow = await env.DB.prepare(
			"SELECT next_follow_up_at FROM markers WHERE id = ?",
		)
			.bind(second.id)
			.first<{ next_follow_up_at: string | null }>();
		expect(deletedRow?.next_follow_up_at).toBeNull();
	});
});
