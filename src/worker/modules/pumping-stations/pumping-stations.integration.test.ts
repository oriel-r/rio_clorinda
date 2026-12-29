import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "../../../shared/api";
import type {
	PumpingStationHistoryResponse,
	PumpingStationListResponse,
	PumpingStationResponse,
} from "../../../shared/pumping-stations";

const BASE = "http://example.com/api/pumping-stations";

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

function patch(id: string, body: unknown) {
	return call(`${BASE}/${id}`, {
		method: "PATCH",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
}

async function list() {
	const response = await call(BASE);
	return (await response.json<PumpingStationListResponse>()).pumpingStations;
}

describe("pumping stations API", () => {
	afterEach(async () => {
		cookie = "";
		await env.DB.prepare("DELETE FROM actor_activity").run();
		await env.DB.prepare("DELETE FROM actor_sessions").run();
		await env.DB.prepare("DELETE FROM pumping_station_status_events").run();
		await env.DB.prepare(
			"UPDATE pumping_stations SET status = 'unknown', status_updated_at = NULL",
		).run();
	});

	it("lists the seeded stations without data", async () => {
		const stations = await list();
		expect(stations.map((station) => station.id).sort()).toEqual([
			"espana-y-barrera",
			"libertad",
			"los-andes-y-barrera",
			"loyola",
			"santiago-del-estero",
			"sarmiento",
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
		expect(stations.find((s) => s.id === "loyola")).toMatchObject({
			name: "Estación de Bombeo Loyola",
			lng: -57.725422,
			lat: -25.263653,
		});
		expect(stations.find((s) => s.id === "libertad")).toMatchObject({
			name: "Estación de Bombeo Libertad",
			lng: -57.712094,
			lat: -25.278333,
		});
		expect(stations.find((s) => s.id === "espana-y-barrera")).toMatchObject({
			name: "Estación de Bombeo Ytororó",
			lng: -57.70625,
			lat: -25.295728,
		});
		expect(stations.find((s) => s.id === "santiago-del-estero")).toMatchObject({
			name: "Estación de Bombeo Santiago del Estero",
			lng: -57.730496,
			lat: -25.276768,
		});
		expect(stations.find((s) => s.id === "sarmiento")).toMatchObject({
			name: "Estación de Bombeo Sarmiento",
			lng: -57.705558,
			lat: -25.28895,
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

	it("records each change in the history, newest first", async () => {
		await patch("zanjon-centrico", { status: "running" });
		await patch("zanjon-centrico", { status: "stopped" });
		const response = await call(`${BASE}/zanjon-centrico/history`);
		expect(response.status).toBe(200);
		const { events } = await response.json<PumpingStationHistoryResponse>();
		expect(events.map((event) => event.status)).toEqual(["stopped", "running"]);

		const other = await call(`${BASE}/espana-y-barrera/history`);
		expect((await other.json<PumpingStationHistoryResponse>()).events).toEqual([]);
	});

	it("returns 404 history for unknown stations", async () => {
		const response = await call(`${BASE}/nope/history`);
		expect(response.status).toBe(404);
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

	it("requires human verification after repeated status changes", async () => {
		expect((await patch("zanjon-centrico", { status: "running" })).status).toBe(200);
		const session = await env.DB.prepare(
			"SELECT session_hash FROM actor_sessions LIMIT 1",
		).first<{ session_hash: string }>();
		expect(session?.session_hash).toBeTruthy();
		const now = Date.now();
		await env.DB.batch(
			Array.from({ length: 9 }, () =>
				env.DB.prepare(
					"INSERT INTO actor_activity (session_hash, ip_hash, kind, amount, created_at) VALUES (?, NULL, 'station_status', 1, ?)",
				).bind(session?.session_hash, now - 1000),
			),
		);
		const blocked = await patch("zanjon-centrico", { status: "stopped" });
		expect(blocked.status).toBe(403);
		expect((await blocked.json<ApiErrorResponse>()).code).toBe("captcha_required");
	});
});
