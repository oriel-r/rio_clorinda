import { describe, expect, it } from "vitest";
import {
	insertSystemSettingSchema,
	selectSystemSettingSchema,
	systemSettingParamSchema,
	updateSystemSettingSchema,
	upsertSystemSettingBodySchema,
} from "./system.validation";

interface ParseableSchema {
	parse(input: unknown): unknown;
	safeParse(input: unknown): { success: boolean };
}

function describeFullSettingSchema(
	name: string,
	getSchema: () => ParseableSchema,
) {
	describe(name, () => {
		it("accepts a valid setting row", () => {
			const valid = {
				key: "system.greeting",
				value: "Hola",
				updatedAt: "2026-12-13T10:15:30.000Z",
			};

			expect(getSchema().parse(valid)).toEqual(valid);
			expect(getSchema().safeParse(valid).success).toBe(true);
		});

		it("accepts empty string values", () => {
			const valid = {
				key: "system.greeting",
				value: "",
				updatedAt: "2026-12-13T10:15:30.000Z",
			};

			expect(getSchema().parse(valid)).toEqual(valid);
		});

		it("accepts keys with letters, digits, dots, underscores, and hyphens up to 128 chars", () => {
			const compositeKey = {
				key: "App_v1.setting-09",
				value: "enabled",
				updatedAt: "2026-12-13T10:15:30.000Z",
			};
			const maxKey = {
				key: "a".repeat(128),
				value: "x".repeat(10_000),
				updatedAt: "2026-12-13T10:15:30.000Z",
			};

			expect(getSchema().parse(compositeKey)).toEqual(compositeKey);
			expect(getSchema().parse(maxKey)).toEqual(maxKey);
		});

		it("rejects empty, oversized, and malformed keys", () => {
			const invalidKeys = [
				"",
				"a".repeat(129),
				"bad key",
				"bad/key",
				"bad?key",
				"bad$key",
			];

			for (const key of invalidKeys) {
				expect(
					getSchema().safeParse({
						key,
						value: "Hola",
						updatedAt: "2026-12-13T10:15:30.000Z",
					}).success,
				).toBe(false);
			}
		});

		it("rejects oversized or non-string values", () => {
			expect(
				getSchema().safeParse({
					key: "system.greeting",
					value: "x".repeat(10_001),
					updatedAt: "2026-12-13T10:15:30.000Z",
				}).success,
			).toBe(false);
			expect(
				getSchema().safeParse({
					key: "system.greeting",
					value: 123,
					updatedAt: "2026-12-13T10:15:30.000Z",
				}).success,
			).toBe(false);
		});

		it("rejects invalid updatedAt timestamps", () => {
			expect(
				getSchema().safeParse({
					key: "system.greeting",
					value: "Hola",
					updatedAt: "not-a-date",
				}).success,
			).toBe(false);
		});
	});
}

describe("system validation schemas", () => {
	describeFullSettingSchema(
		"selectSystemSettingSchema",
		() => selectSystemSettingSchema,
	);
	describeFullSettingSchema(
		"insertSystemSettingSchema",
		() => insertSystemSettingSchema,
	);

	describe("updateSystemSettingSchema", () => {
		it("accepts partial update objects", () => {
			expect(updateSystemSettingSchema.parse({})).toEqual({});
			expect(updateSystemSettingSchema.parse({ value: "new" })).toEqual({
				value: "new",
			});
			expect(updateSystemSettingSchema.parse({ value: "" })).toEqual({
				value: "",
			});
			expect(
				updateSystemSettingSchema.parse({
					updatedAt: "2026-12-13T10:15:30.000Z",
				}),
			).toEqual({
				updatedAt: "2026-12-13T10:15:30.000Z",
			});
			expect(
				updateSystemSettingSchema.parse({ key: "system.greeting_v2-beta" }),
			).toEqual({
				key: "system.greeting_v2-beta",
			});
		});

		it("rejects invalid provided fields", () => {
			expect(
				updateSystemSettingSchema.safeParse({ key: "bad key!" }).success,
			).toBe(false);
			expect(updateSystemSettingSchema.safeParse({ key: "" }).success).toBe(
				false,
			);
			expect(
				updateSystemSettingSchema.safeParse({ key: "a".repeat(129) }).success,
			).toBe(false);
			expect(
				updateSystemSettingSchema.safeParse({ value: "x".repeat(10_001) })
					.success,
			).toBe(false);
			expect(
				updateSystemSettingSchema.safeParse({ value: 123 }).success,
			).toBe(false);
			expect(
				updateSystemSettingSchema.safeParse({ updatedAt: "not-a-date" })
					.success,
			).toBe(false);
		});
	});

	describe("systemSettingParamSchema", () => {
		it("accepts valid setting key params", () => {
			expect(systemSettingParamSchema.parse({ key: "system.greeting" })).toEqual(
				{ key: "system.greeting" },
			);
			expect(
				systemSettingParamSchema.parse({ key: "a".repeat(128) }),
			).toEqual({ key: "a".repeat(128) });
		});

		it("rejects missing or invalid key params", () => {
			expect(systemSettingParamSchema.safeParse({}).success).toBe(false);
			expect(systemSettingParamSchema.safeParse({ key: "" }).success).toBe(
				false,
			);
			expect(
				systemSettingParamSchema.safeParse({ key: "bad key" }).success,
			).toBe(false);
			expect(
				systemSettingParamSchema.safeParse({ key: "a".repeat(129) }).success,
			).toBe(false);
		});
	});

	describe("upsertSystemSettingBodySchema", () => {
		it("accepts non-empty, empty, and max-length string values", () => {
			expect(upsertSystemSettingBodySchema.parse({ value: "Hola" })).toEqual({
				value: "Hola",
			});
			expect(upsertSystemSettingBodySchema.parse({ value: "" })).toEqual({
				value: "",
			});
			expect(
				upsertSystemSettingBodySchema.parse({ value: "x".repeat(10_000) }),
			).toEqual({
				value: "x".repeat(10_000),
			});
		});

		it("rejects missing, non-string, and oversized values", () => {
			expect(upsertSystemSettingBodySchema.safeParse({}).success).toBe(false);
			expect(upsertSystemSettingBodySchema.safeParse({ value: 123 }).success).toBe(
				false,
			);
			expect(
				upsertSystemSettingBodySchema.safeParse({ value: "x".repeat(10_001) })
					.success,
			).toBe(false);
		});
	});
});
