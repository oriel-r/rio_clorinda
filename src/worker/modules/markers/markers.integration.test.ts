import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	MAX_ACTIVE_MARKERS,
	type MarkerListResponse,
	type MarkerResponse,
} from "../../../shared/markers";

const BASE = "http://example.com/api/markers";
const IN_BOUNDS = { lng: -57.7, lat: -25.28 };

function post(body: unknown) {
	return exports.default.fetch(BASE, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

function patch(id: string, body: unknown) {
	return exports.default.fetch(`${BASE}/${id}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function list(): Promise<MarkerResponse[]> {
	const response = await exports.default.fetch(BASE);
	return (await response.json<MarkerListResponse>()).markers;
}

describe("markers API", () => {
	afterEach(async () => {
		await env.DB.prepare("DELETE FROM markers").run();
	});

	it("returns an empty list initially", async () => {
		expect(await list()).toEqual([]);
	});

	it("creates a marker and lists it", async () => {
		const response = await post(IN_BOUNDS);
		expect(response.status).toBe(201);
		const created = await response.json<MarkerResponse>();
		expect(created).toMatchObject(IN_BOUNDS);
		expect(await list()).toEqual([created]);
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

	it("returns 404 when moving an unknown marker", async () => {
		const response = await patch(crypto.randomUUID(), IN_BOUNDS);
		expect(response.status).toBe(404);
	});

	it("returns 400 for a malformed id", async () => {
		expect((await patch("nope", IN_BOUNDS)).status).toBe(400);
	});

	it("soft deletes a marker and hides it afterwards", async () => {
		const created = await (await post(IN_BOUNDS)).json<MarkerResponse>();
		const response = await exports.default.fetch(`${BASE}/${created.id}`, {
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

		const again = await exports.default.fetch(`${BASE}/${created.id}`, {
			method: "DELETE",
		});
		expect(again.status).toBe(404);
		expect((await patch(created.id, IN_BOUNDS)).status).toBe(404);
	});

	it("returns 409 once the active marker limit is reached", async () => {
		const now = new Date().toISOString();
		const statements = Array.from({ length: MAX_ACTIVE_MARKERS }, () =>
			env.DB.prepare(
				"INSERT INTO markers (id, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
			).bind(crypto.randomUUID(), IN_BOUNDS.lng, IN_BOUNDS.lat, now, now),
		);
		await env.DB.batch(statements);

		const response = await post(IN_BOUNDS);
		expect(response.status).toBe(409);
		expect((await response.json<ApiErrorResponse>()).error).toBe(
			"Marker limit reached",
		);
	});
});
