import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { ApiErrorResponse, HealthResponse, HelloResponse } from "../shared/api";
import app from "./index";

describe("Worker API", () => {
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
});
