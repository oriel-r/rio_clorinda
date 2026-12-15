import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "../../../shared/api";
import type {
	PumpingStationListResponse,
	PumpingStationResponse,
} from "../../../shared/pumping-stations";

const BASE = "http://example.com/api/pumping-stations";

function patch(id: string, body: unknown) {
	return exports.default.fetch(`${BASE}/${id}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function list() {
	const response = await exports.default.fetch(BASE);
	return (await response.json<PumpingStationListResponse>()).pumpingStations;
}

describe("pumping stations API", () => {
	afterEach(async () => {
		await env.DB.prepare(
			"UPDATE pumping_stations SET status = 'unknown', status_updated_at = NULL",
		).run();
	});

	it("lists the three seeded stations without data", async () => {
		const stations = await list();
		expect(stations.map((station) => station.id).sort()).toEqual([
			"espana-y-barrera",
			"los-andes-y-barrera",
			"zanjon-centrico",
		]);
		for (const station of stations) {
			expect(station.status).toBe("unknown");
			expect(station.statusUpdatedAt).toBeNull();
		}
		expect(stations.find((s) => s.id === "zanjon-centrico")).toMatchObject({
			lng: -57.713882,
			lat: -25.285045,
		});
	});

	it("updates the status and persists it", async () => {
		const response = await patch("zanjon-centrico", { status: "running" });
		expect(response.status).toBe(200);
		const updated = await response.json<PumpingStationResponse>();
		expect(updated.status).toBe("running");
		expect(updated.statusUpdatedAt).not.toBeNull();

		const persisted = (await list()).find((s) => s.id === "zanjon-centrico");
		expect(persisted?.status).toBe("running");
	});

	it("rejects invalid statuses", async () => {
		const response = await patch("zanjon-centrico", { status: "exploded" });
		expect(response.status).toBe(400);
	});

	it("returns 404 for unknown stations", async () => {
		const response = await patch("nope", { status: "stopped" });
		expect(response.status).toBe(404);
		expect((await response.json<ApiErrorResponse>()).error).toBe("Not Found");
	});
});
