import { describe, expect, it } from "vitest";
import {
	apiErrorResponseSchema,
	healthResponseSchema,
	helloResponseSchema,
	systemSettingResponseSchema,
	validationIssueSchema,
} from "./api";

describe("shared API schemas", () => {
	describe("validationIssueSchema", () => {
		it("parses valid validation issues", () => {
			const valid = { path: "key", message: "Invalid setting key" };

			expect(validationIssueSchema.parse(valid)).toEqual(valid);
			expect(validationIssueSchema.safeParse(valid)).toEqual({
				success: true,
				data: valid,
			});
		});

		it("rejects missing or non-string fields", () => {
			expect(validationIssueSchema.safeParse({ path: "key" }).success).toBe(
				false,
			);
			expect(validationIssueSchema.safeParse({ message: "Required" }).success).toBe(
				false,
			);
			expect(
				validationIssueSchema.safeParse({ path: 123, message: "Required" })
					.success,
			).toBe(false);
			expect(
				validationIssueSchema.safeParse({ path: "key", message: 456 }).success,
			).toBe(false);
			expect(() => validationIssueSchema.parse(null)).toThrow();
		});
	});

	describe("apiErrorResponseSchema", () => {
		it("parses minimal, path-bearing, and issue-bearing error payloads", () => {
			const minimal = { error: "Service Unavailable" };
			const withPath = { error: "Not Found", path: "/api/settings/missing.key" };
			const withIssues = {
				error: "Validation Error",
				issues: [{ path: "key", message: "Invalid setting key" }],
			};
			const withBoth = {
				error: "Validation Error",
				path: "/api/settings/bad%20key",
				issues: [{ path: "key", message: "Invalid setting key" }],
			};

			expect(apiErrorResponseSchema.parse(minimal)).toEqual(minimal);
			expect(apiErrorResponseSchema.parse(withPath)).toEqual(withPath);
			expect(apiErrorResponseSchema.parse(withIssues)).toEqual(withIssues);
			expect(apiErrorResponseSchema.safeParse(withBoth)).toEqual({
				success: true,
				data: withBoth,
			});
		});

		it("rejects invalid error, path, or issues entries", () => {
			expect(apiErrorResponseSchema.safeParse({}).success).toBe(false);
			expect(apiErrorResponseSchema.safeParse({ error: 500 }).success).toBe(
				false,
			);
			expect(
				apiErrorResponseSchema.safeParse({ error: "Not Found", path: 404 })
					.success,
			).toBe(false);
			expect(
				apiErrorResponseSchema.safeParse({
					error: "Validation Error",
					issues: [{ path: 123, message: "Invalid" }],
				}).success,
			).toBe(false);
			expect(
				apiErrorResponseSchema.safeParse({
					error: "Validation Error",
					issues: [{ path: "key" }],
				}).success,
			).toBe(false);
			expect(() =>
				apiErrorResponseSchema.parse({
					error: "Validation Error",
					issues: ["invalid"],
				}),
			).toThrow();
		});
	});

	describe("healthResponseSchema", () => {
		it("parses valid health response with ISO timestamp", () => {
			const valid = {
				status: "ok",
				timestamp: "2026-12-13T10:15:30.000Z",
			};

			expect(healthResponseSchema.parse(valid)).toEqual(valid);
			expect(healthResponseSchema.safeParse(valid)).toEqual({
				success: true,
				data: valid,
			});
		});

		it("rejects non-ok status, invalid timestamps, and missing fields", () => {
			expect(
				healthResponseSchema.safeParse({
					status: "error",
					timestamp: "2026-12-13T10:15:30.000Z",
				}).success,
			).toBe(false);
			expect(
				healthResponseSchema.safeParse({
					status: "ok",
					timestamp: "not-a-timestamp",
				}).success,
			).toBe(false);
			expect(
				healthResponseSchema.safeParse({
					status: "ok",
					timestamp: "2026-12-13",
				}).success,
			).toBe(false);
			expect(() => healthResponseSchema.parse({ status: "ok" })).toThrow();
		});
	});

	describe("helloResponseSchema", () => {
		it("parses valid greeting response", () => {
			const valid = { message: "Hola desde Hono en Cloudflare Workers" };

			expect(helloResponseSchema.parse(valid)).toEqual(valid);
			expect(helloResponseSchema.safeParse(valid)).toEqual({
				success: true,
				data: valid,
			});
		});

		it("rejects non-string or missing message", () => {
			expect(helloResponseSchema.safeParse({ message: 42 }).success).toBe(false);
			expect(helloResponseSchema.safeParse({ message: null }).success).toBe(
				false,
			);
			expect(() => helloResponseSchema.parse({})).toThrow();
		});
	});

	describe("systemSettingResponseSchema", () => {
		it("parses valid system setting responses including empty values", () => {
			const populated = {
				key: "system.greeting",
				value: "Hola",
				updatedAt: "2026-12-13T10:15:30.000Z",
			};
			const emptyValue = {
				key: "system.greeting",
				value: "",
				updatedAt: "2026-12-13T10:15:30.000Z",
			};

			expect(systemSettingResponseSchema.parse(populated)).toEqual(populated);
			expect(systemSettingResponseSchema.safeParse(emptyValue)).toEqual({
				success: true,
				data: emptyValue,
			});
		});

		it("rejects missing fields, wrong types, and invalid updatedAt timestamps", () => {
			expect(
				systemSettingResponseSchema.safeParse({
					key: "system.greeting",
					value: "Hola",
				}).success,
			).toBe(false);
			expect(
				systemSettingResponseSchema.safeParse({
					value: "Hola",
					updatedAt: "2026-12-13T10:15:30.000Z",
				}).success,
			).toBe(false);
			expect(
				systemSettingResponseSchema.safeParse({
					key: "system.greeting",
					updatedAt: "2026-12-13T10:15:30.000Z",
				}).success,
			).toBe(false);
			expect(
				systemSettingResponseSchema.safeParse({
					key: 123,
					value: "Hola",
					updatedAt: "2026-12-13T10:15:30.000Z",
				}).success,
			).toBe(false);
			expect(
				systemSettingResponseSchema.safeParse({
					key: "system.greeting",
					value: 123,
					updatedAt: "2026-12-13T10:15:30.000Z",
				}).success,
			).toBe(false);
			expect(() =>
				systemSettingResponseSchema.parse({
					key: "system.greeting",
					value: "Hola",
					updatedAt: "not-a-date",
				}),
			).toThrow();
		});
	});
});
