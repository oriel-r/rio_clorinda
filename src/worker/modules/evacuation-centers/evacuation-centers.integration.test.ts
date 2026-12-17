import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import type { EvacuationCenterListResponse } from "../../../shared/evacuation-centers";

const BASE = "http://example.com/api/evacuation-centers";

async function list() {
	const response = await exports.default.fetch(BASE);
	expect(response.status).toBe(200);
	return (await response.json<EvacuationCenterListResponse>()).evacuationCenters;
}

describe("evacuation centers API", () => {
	afterEach(async () => {
		await env.DB.prepare("DELETE FROM evacuation_centers").run();
	});

	it("returns an empty list when no centers are loaded", async () => {
		expect(await list()).toEqual([]);
	});

	it("lists manually inserted centers ordered by name", async () => {
		await env.DB.batch([
			env.DB.prepare(
				"INSERT INTO evacuation_centers (id, name, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
			).bind(
				"escuela-9",
				"Escuela N° 9",
				-57.71,
				-25.28,
				"2026-12-16T00:00:00.000Z",
				"2026-12-16T00:00:00.000Z",
			),
			env.DB.prepare(
				"INSERT INTO evacuation_centers (id, name, lng, lat, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
			).bind(
				"club-social",
				"Club Social",
				-57.72,
				-25.29,
				"2026-12-16T00:00:00.000Z",
				"2026-12-16T00:00:00.000Z",
			),
		]);

		const centers = await list();
		expect(centers.map((center) => center.id)).toEqual([
			"club-social",
			"escuela-9",
		]);
		expect(centers[0]).toEqual({
			id: "club-social",
			name: "Club Social",
			lng: -57.72,
			lat: -25.29,
		});
	});
});
