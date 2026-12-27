import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiErrorResponse } from "../../../shared/api";
import type {
	RoadClosureListResponse,
	RoadClosureResponse,
} from "../../../shared/road-closures";
import app from "../../index";

const BASE = "http://example.com/api/road-closures";
const SEEDED_ID = "san-ignacio-de-loyola";
const SEEDED_FERRY_ID = "balsa-puerto-pilcomayo";
const SEEDED_PASARELA_ID = "pasarela-de-la-fraternidad";
const AUTH_HEADERS = {
	Authorization: "Bearer test-operator-token",
	"Content-Type": "application/json",
};

async function list() {
	const response = await exports.default.fetch(BASE);
	expect(response.status).toBe(200);
	return (await response.json<RoadClosureListResponse>()).roadClosures;
}

describe("road closures API", () => {
	afterEach(async () => {
		await env.DB.prepare(
			"DELETE FROM road_closures WHERE id NOT IN (?, ?, ?)",
		)
			.bind(SEEDED_ID, SEEDED_FERRY_ID, SEEDED_PASARELA_ID)
			.run();
	});

	it("returns the seeded closures ordered by start date", async () => {
		const closures = await list();
		expect(closures).toHaveLength(3);
		expect(closures[0]).toMatchObject({
			id: SEEDED_PASARELA_ID,
			title: "Pasarela de la Fraternidad",
			description: "Circulación cortada en la pasarela internacional.",
			lng: -57.7089926,
			lat: -25.286503,
			startsAt: null,
			endsAt: null,
		});
		expect(closures[1]).toMatchObject({
			id: SEEDED_FERRY_ID,
			title: "Balsa Puerto Pilcomayo – Itá Enramada",
			description: "Servicio de balsa sin brindar servicio.",
			lng: -57.65198,
			lat: -25.37258,
			startsAt: "2026-12-11T03:00:00.000Z",
			endsAt: null,
		});
		expect(closures[2]).toMatchObject({
			id: SEEDED_ID,
			title: "Paso Internacional San Ignacio de Loyola",
			description: "Circulación cortada en el paso internacional.",
			lng: -57.727228,
			lat: -25.265117,
			startsAt: "2026-12-21T03:00:00.000Z",
			endsAt: null,
		});
	});

	it("requires operator bearer token for POST, PATCH and DELETE", async () => {
		const unauthorizedCases: Array<{ url: string; init: RequestInit }> = [
			{
				url: BASE,
				init: {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						title: "Puente cortado",
						lng: -57.71,
						lat: -25.28,
					}),
				},
			},
			{
				url: `${BASE}/${SEEDED_ID}`,
				init: {
					method: "PATCH",
					headers: {
						"Content-Type": "application/json",
						Authorization: "Bearer wrong-token",
					},
					body: JSON.stringify({ title: "Intento no autorizado" }),
				},
			},
			{
				url: `${BASE}/${SEEDED_ID}`,
				init: { method: "DELETE" },
			},
		];

		for (const testCase of unauthorizedCases) {
			const response = await exports.default.fetch(testCase.url, testCase.init);
			expect(response.status).toBe(401);
			expect((await response.json<ApiErrorResponse>()).code).toBe(
				"operator_auth_required",
			);
		}
	});

	it("fails closed with 503 when OPERATOR_TOKEN is not configured", async () => {
		const response = await app.fetch(
			new Request(BASE, {
				method: "POST",
				headers: AUTH_HEADERS,
				body: JSON.stringify({
					title: "Puente cortado",
					lng: -57.71,
					lat: -25.28,
				}),
			}),
			{ ...env, OPERATOR_TOKEN: undefined },
		);
		expect(response.status).toBe(503);
		expect((await response.json<ApiErrorResponse>()).code).toBe(
			"operator_auth_required",
		);
	});

	it("creates, updates, clears timestamps, validates windows, and soft-deletes a closure", async () => {
		const createResponse = await exports.default.fetch(BASE, {
			method: "POST",
			headers: AUTH_HEADERS,
			body: JSON.stringify({
				id: "puente-test",
				title: "Puente de prueba",
				description: "Obras viales",
				lng: -57.715,
				lat: -25.282,
				startsAt: "2026-12-22T00:00:00-03:00",
				endsAt: "2026-12-23T06:00:00-03:00",
			}),
		});
		expect(createResponse.status).toBe(201);
		const created = await createResponse.json<RoadClosureResponse>();
		expect(created).toMatchObject({
			id: "puente-test",
			title: "Puente de prueba",
			description: "Obras viales",
			lng: -57.715,
			lat: -25.282,
			startsAt: "2026-12-22T03:00:00.000Z",
			endsAt: "2026-12-23T09:00:00.000Z",
		});

		const duplicate = await exports.default.fetch(BASE, {
			method: "POST",
			headers: AUTH_HEADERS,
			body: JSON.stringify({
				id: "puente-test",
				title: "Duplicado",
				lng: -57.715,
				lat: -25.282,
			}),
		});
		expect(duplicate.status).toBe(409);

		const invalidWindow = await exports.default.fetch(
			`${BASE}/puente-test`,
			{
				method: "PATCH",
				headers: AUTH_HEADERS,
				body: JSON.stringify({
					endsAt: "2026-12-21T00:00:00.000Z",
				}),
			},
		);
		expect(invalidWindow.status).toBe(400);

		const patchedResponse = await exports.default.fetch(
			`${BASE}/puente-test`,
			{
				method: "PATCH",
				headers: AUTH_HEADERS,
				body: JSON.stringify({
					title: "Puente actualizado",
					description: "   ",
					startsAt: null,
					endsAt: null,
				}),
			},
		);
		expect(patchedResponse.status).toBe(200);
		const patched = await patchedResponse.json<RoadClosureResponse>();
		expect(patched).toMatchObject({
			id: "puente-test",
			title: "Puente actualizado",
			description: null,
			startsAt: null,
			endsAt: null,
		});

		const deleteResponse = await exports.default.fetch(
			`${BASE}/puente-test`,
			{
				method: "DELETE",
				headers: { Authorization: "Bearer test-operator-token" },
			},
		);
		expect(deleteResponse.status).toBe(204);

		const afterDelete = await list();
		expect(afterDelete.some((item) => item.id === "puente-test")).toBe(false);

		const missingPatch = await exports.default.fetch(`${BASE}/puente-test`, {
			method: "PATCH",
			headers: AUTH_HEADERS,
			body: JSON.stringify({ title: "Ya eliminado" }),
		});
		expect(missingPatch.status).toBe(404);
	});

	it("excludes expired closures from GET /api/road-closures", async () => {
		await env.DB.prepare(
			"INSERT INTO road_closures (id, title, description, lng, lat, starts_at, ends_at, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		)
			.bind(
				"corte-vencido",
				"Corte vencido",
				null,
				-57.71,
				-25.28,
				"2020-01-01T00:00:00.000Z",
				"2020-01-02T00:00:00.000Z",
				"2020-01-01T00:00:00.000Z",
				"2020-01-01T00:00:00.000Z",
				null,
			)
			.run();

		const closures = await list();
		expect(closures.some((item) => item.id === "corte-vencido")).toBe(false);
		expect(closures.some((item) => item.id === SEEDED_ID)).toBe(true);
	});
});
