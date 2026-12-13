import { afterEach, describe, expect, it, vi } from "vitest";
import {
	getHealth,
	getHello,
	getSystemSetting,
	upsertSystemSetting,
} from "./api";

function createJsonResponse(payload: unknown, status = 200): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("API client", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe("getHealth", () => {
		it("parses valid health response payload", async () => {
			const payload = {
				status: "ok",
				timestamp: "2026-12-13T10:15:30.000Z",
			};
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				createJsonResponse(payload),
			);

			await expect(getHealth()).resolves.toEqual(payload);
		});

		it("rejects when response JSON violates schema", async () => {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				createJsonResponse({ status: "broken", timestamp: "bad" }),
			);

			await expect(getHealth()).rejects.toThrow();
		});
	});

	describe("getHello", () => {
		it("parses valid greeting response payload", async () => {
			const payload = { message: "Hola" };
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				createJsonResponse(payload),
			);

			await expect(getHello()).resolves.toEqual(payload);
		});

		it("rejects when response JSON violates schema", async () => {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				createJsonResponse({ message: 42 }),
			);

			await expect(getHello()).rejects.toThrow();
		});
	});

	describe("getSystemSetting", () => {
		it("requests GET /api/settings/:key with encoded key and parses valid response", async () => {
			const payload = {
				key: "system/greeting test",
				value: "Hola Clorinda",
				updatedAt: "2026-12-13T10:15:30.000Z",
			};
			const fetchSpy = vi
				.spyOn(globalThis, "fetch")
				.mockResolvedValueOnce(createJsonResponse(payload));

			await expect(getSystemSetting("system/greeting test")).resolves.toEqual(
				payload,
			);

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			const [input, init] = fetchSpy.mock.calls[0];
			const url =
				typeof input === "string"
					? input
					: input instanceof URL
						? input.toString()
						: new URL(input.url).pathname;
			const method =
				init?.method ?? (input instanceof Request ? input.method : "GET");
			expect(url).toBe("/api/settings/system%2Fgreeting%20test");
			expect(method.toUpperCase()).toBe("GET");
		});

		it("throws an Error with server error message on 404 or 400 responses", async () => {
			vi.spyOn(globalThis, "fetch")
				.mockResolvedValueOnce(
					createJsonResponse(
						{ error: "Not Found", path: "/api/settings/missing.key" },
						404,
					),
				)
				.mockResolvedValueOnce(
					createJsonResponse(
						{
							error: "Validation Error",
							issues: [{ path: "key", message: "Invalid key" }],
						},
						400,
					),
				);

			await expect(getSystemSetting("missing.key")).rejects.toThrow("Not Found");
			await expect(getSystemSetting("bad key")).rejects.toThrow(
				"Validation Error",
			);
		});

		it("rejects when response JSON violates SystemSettingResponse schema", async () => {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				createJsonResponse({ key: "system.greeting", value: "ok" }),
			);

			await expect(getSystemSetting("system.greeting")).rejects.toThrow();
		});
	});

	describe("upsertSystemSetting", () => {
		it("sends PUT /api/settings/:key with JSON body and parses valid response", async () => {
			const payload = {
				key: "system/greeting test",
				value: "Hola Clorinda",
				updatedAt: "2026-12-13T10:15:30.000Z",
			};
			const fetchSpy = vi
				.spyOn(globalThis, "fetch")
				.mockResolvedValueOnce(createJsonResponse(payload));

			await expect(
				upsertSystemSetting("system/greeting test", "Hola Clorinda"),
			).resolves.toEqual(payload);

			expect(fetchSpy).toHaveBeenCalledTimes(1);
			const [input, init] = fetchSpy.mock.calls[0];
			const url =
				typeof input === "string"
					? input
					: input instanceof URL
						? input.toString()
						: new URL(input.url).pathname;
			const method =
				init?.method ?? (input instanceof Request ? input.method : "GET");
			const headers = new Headers(
				init?.headers ?? (input instanceof Request ? input.headers : undefined),
			);
			const rawBody = typeof init?.body === "string" ? init.body : "";

			expect(url).toBe("/api/settings/system%2Fgreeting%20test");
			expect(method.toUpperCase()).toBe("PUT");
			expect(headers.get("content-type")).toContain("application/json");
			expect(typeof init?.body).toBe("string");
			expect(JSON.parse(rawBody)).toEqual({ value: "Hola Clorinda" });
		});

		it("rejects when server returns a malformed response payload", async () => {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				createJsonResponse({ key: "system.greeting", value: "ok" }),
			);

			await expect(
				upsertSystemSetting("system.greeting", "ok"),
			).rejects.toThrow();
		});

		it("throws an Error with server error message on error responses", async () => {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				createJsonResponse(
					{
						error: "Validation Error",
						issues: [{ path: "value", message: "Required" }],
					},
					400,
				),
			);

			await expect(
				upsertSystemSetting("system.greeting", "ok"),
			).rejects.toThrow("Validation Error");
		});
	});
});
