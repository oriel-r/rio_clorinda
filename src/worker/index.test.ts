import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import type { ApiErrorResponse, HealthResponse, HelloResponse } from "../shared/api";
import app from "./index";

interface SystemSettingPayload {
	key: string;
	value: string;
	updatedAt: string;
}

const AUTH_HEADERS = { Authorization: "Bearer test-operator-token" };

describe("Worker API", () => {
	afterEach(async () => {
		await env.DB.prepare("DELETE FROM system_settings").run();
	});

	it("returns health status and ISO timestamp on GET /api/health", async () => {
		const response = await exports.default.fetch("http://example.com/api/health");
		expect(response.status).toBe(200);

		const body = await response.json<HealthResponse>();
		expect(body).toEqual({
			status: "ok",
			timestamp: expect.any(String),
		});
		expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
	});

	it("returns 503 when D1 is unavailable on GET /api/health", async () => {
		const failingDb = {
			prepare() {
				throw new Error("D1 unavailable");
			},
		} as unknown as D1Database;

		const response = await app.fetch(
			new Request("http://example.com/api/health"),
			{ ...env, DB: failingDb },
		);
		expect(response.status).toBe(503);

		const body = await response.json<ApiErrorResponse>();
		expect(body).toEqual({
			error: "Service Unavailable",
		});
	});

	it("returns greeting message on GET /api/hello", async () => {
		const response = await exports.default.fetch("http://example.com/api/hello");
		expect(response.status).toBe(200);

		const body = await response.json<HelloResponse>();
		expect(body).toEqual({
			message: "Hola desde Hono en Cloudflare Workers",
		});
	});

	it("returns JSON 404 payload on unknown API route", async () => {
		const response = await exports.default.fetch(
			"http://example.com/api/non-existent",
		);
		expect(response.status).toBe(404);

		const body = await response.json<ApiErrorResponse>();
		expect(body).toEqual({
			error: "Not Found",
			path: "/api/non-existent",
		});
	});

	it("returns JSON 404 when getting a missing setting on GET /api/settings/:key", async () => {
		const response = await exports.default.fetch(
			"http://example.com/api/settings/missing.key",
		);
		expect(response.status).toBe(404);

		const body = await response.json<ApiErrorResponse>();
		expect(body).toEqual({
			error: "Not Found",
			path: "/api/settings/missing.key",
		});
	});

	it("returns 400 validation error when getting an invalid key on GET /api/settings/:key", async () => {
		const response = await exports.default.fetch(
			"http://example.com/api/settings/invalid%20key",
		);
		expect(response.status).toBe(400);

		const body = await response.json<ApiErrorResponse>();
		expect(body).toEqual({
			error: "Validation Error",
			issues: [{ path: "key", message: expect.any(String) }],
		});
	});

	it("upserts, retrieves, and updates a setting in place via PUT and GET /api/settings/:key", async () => {
		const putResponse = await exports.default.fetch(
			"http://example.com/api/settings/system.greeting",
			{
				method: "PUT",
				headers: { "Content-Type": "application/json", ...AUTH_HEADERS },
				body: JSON.stringify({ value: "Hola Clorinda" }),
			},
		);
		expect(putResponse.status).toBe(200);

		const putBody = await putResponse.json<SystemSettingPayload>();
		expect(putBody).toEqual({
			key: "system.greeting",
			value: "Hola Clorinda",
			updatedAt: expect.any(String),
		});
		expect(new Date(putBody.updatedAt).toISOString()).toBe(putBody.updatedAt);

		const getResponse = await exports.default.fetch(
			"http://example.com/api/settings/system.greeting",
		);
		expect(getResponse.status).toBe(200);
		expect(await getResponse.json<SystemSettingPayload>()).toEqual(putBody);

		const updateResponse = await exports.default.fetch(
			"http://example.com/api/settings/system.greeting",
			{
				method: "PUT",
				headers: { "Content-Type": "application/json", ...AUTH_HEADERS },
				body: JSON.stringify({ value: "" }),
			},
		);
		expect(updateResponse.status).toBe(200);

		const updatedBody = await updateResponse.json<SystemSettingPayload>();
		expect(updatedBody).toEqual({
			key: "system.greeting",
			value: "",
			updatedAt: expect.any(String),
		});
		expect(new Date(updatedBody.updatedAt).toISOString()).toBe(
			updatedBody.updatedAt,
		);

		const afterUpdateResponse = await exports.default.fetch(
			"http://example.com/api/settings/system.greeting",
		);
		expect(afterUpdateResponse.status).toBe(200);
		expect(await afterUpdateResponse.json<SystemSettingPayload>()).toEqual(
			updatedBody,
		);
	});

	it("returns 400 validation error when PUT /api/settings/:key body is missing value or has non-string value", async () => {
		for (const payload of [{}, { value: 123 }]) {
			const response = await exports.default.fetch(
				"http://example.com/api/settings/system.greeting",
				{
					method: "PUT",
					headers: { "Content-Type": "application/json", ...AUTH_HEADERS },
					body: JSON.stringify(payload),
				},
			);
			expect(response.status).toBe(400);

			const body = await response.json<ApiErrorResponse>();
			expect(body).toEqual({
				error: "Validation Error",
				issues: [{ path: "value", message: expect.any(String) }],
			});
		}
	});

	it("returns 400 validation error when PUT /api/settings/:key has an invalid key param", async () => {
		const response = await exports.default.fetch(
			"http://example.com/api/settings/bad%20key!",
			{
				method: "PUT",
				headers: { "Content-Type": "application/json", ...AUTH_HEADERS },
				body: JSON.stringify({ value: "ok" }),
			},
		);
		expect(response.status).toBe(400);

		const body = await response.json<ApiErrorResponse>();
		expect(body).toEqual({
			error: "Validation Error",
			issues: [{ path: "key", message: expect.any(String) }],
		});
	});

	it("returns 400 JSON error when PUT /api/settings/:key receives malformed JSON", async () => {
		const response = await exports.default.fetch(
			"http://example.com/api/settings/system.greeting",
			{
				method: "PUT",
				headers: { "Content-Type": "application/json", ...AUTH_HEADERS },
				body: "{invalid",
			},
		);
		expect(response.status).toBe(400);
		expect(response.headers.get("content-type")).toContain("application/json");

		const body = await response.json<ApiErrorResponse>();
		expect(body).toMatchObject({
			error: expect.any(String),
		});
		expect(body.error.length).toBeGreaterThan(0);
	});

	it("requires a valid operator bearer token for PUT /api/settings/:key", async () => {
		const invalidAuthHeaders: Array<Record<string, string>> = [
			{ "Content-Type": "application/json" },
			{
				"Content-Type": "application/json",
				Authorization: "Bearer wrong-token",
			},
		];
		for (const headers of invalidAuthHeaders) {
			const response = await exports.default.fetch(
				"http://example.com/api/settings/system.greeting",
				{
					method: "PUT",
					headers,
					body: JSON.stringify({ value: "ok" }),
				},
			);
			expect(response.status).toBe(401);
			expect((await response.json<ApiErrorResponse>()).code).toBe(
				"operator_auth_required",
			);
		}
	});

	it("fails closed with 503 when OPERATOR_TOKEN is not configured", async () => {
		const response = await app.fetch(
			new Request("http://example.com/api/settings/system.greeting", {
				method: "PUT",
				headers: { "Content-Type": "application/json", ...AUTH_HEADERS },
				body: JSON.stringify({ value: "ok" }),
			}),
			{ ...env, OPERATOR_TOKEN: undefined },
		);
		expect(response.status).toBe(503);
		expect((await response.json<ApiErrorResponse>()).code).toBe(
			"operator_auth_required",
		);
	});
});
