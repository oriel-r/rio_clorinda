import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { createDb } from "../../platform/cloudflare/db";
import { createSystemRepository } from "./system.repository";

function createFailingDb(): D1Database {
	return {
		prepare() {
			throw new Error("D1 unavailable");
		},
	} as unknown as D1Database;
}

describe("createSystemRepository", () => {
	afterEach(async () => {
		await env.DB.prepare("DELETE FROM system_settings").run();
	});

	describe("pingDatabase", () => {
		it("resolves cleanly against real migrated D1", async () => {
			const repo = createSystemRepository({ db: createDb(env.DB) });

			await expect(repo.pingDatabase()).resolves.toBeUndefined();
		});

		it("rejects when given a failing D1 binding", async () => {
			const repo = createSystemRepository({ db: createDb(createFailingDb()) });

			await expect(repo.pingDatabase()).rejects.toThrow();
		});
	});

	describe("getSetting", () => {
		it("returns null when the key does not exist", async () => {
			const repo = createSystemRepository({ db: createDb(env.DB) });

			await expect(repo.getSetting("missing.key")).resolves.toBeNull();
		});
	});

	describe("upsertSetting", () => {
		it("inserts a new row into system_settings with updatedAt from now().toISOString()", async () => {
			const fixedNow = new Date("2026-12-13T10:15:30.000Z");
			const repo = createSystemRepository({
				db: createDb(env.DB),
				now: () => fixedNow,
			});

			const inserted = await repo.upsertSetting("system.greeting", "Hola Clorinda");

			expect(inserted).toEqual({
				key: "system.greeting",
				value: "Hola Clorinda",
				updatedAt: "2026-12-13T10:15:30.000Z",
			});
			await expect(repo.getSetting("system.greeting")).resolves.toEqual({
				key: "system.greeting",
				value: "Hola Clorinda",
				updatedAt: "2026-12-13T10:15:30.000Z",
			});
		});

		it("updates value and updatedAt in place when called again with the same key", async () => {
			let currentTime = new Date("2026-12-13T10:00:00.000Z");
			const repo = createSystemRepository({
				db: createDb(env.DB),
				now: () => currentTime,
			});

			await repo.upsertSetting("system.greeting", "Initial value");
			await repo.upsertSetting("system.other", "Untouched");

			currentTime = new Date("2026-12-13T12:30:00.000Z");
			const updated = await repo.upsertSetting("system.greeting", "Updated value");

			expect(updated).toEqual({
				key: "system.greeting",
				value: "Updated value",
				updatedAt: "2026-12-13T12:30:00.000Z",
			});
			await expect(repo.getSetting("system.greeting")).resolves.toEqual({
				key: "system.greeting",
				value: "Updated value",
				updatedAt: "2026-12-13T12:30:00.000Z",
			});
			await expect(repo.getSetting("system.other")).resolves.toEqual({
				key: "system.other",
				value: "Untouched",
				updatedAt: "2026-12-13T10:00:00.000Z",
			});
		});

		it("supports empty string values and defaults now when omitted", async () => {
			const repo = createSystemRepository({ db: createDb(env.DB) });

			const result = await repo.upsertSetting("empty.setting", "");

			expect(result.key).toBe("empty.setting");
			expect(result.value).toBe("");
			expect(new Date(result.updatedAt).toISOString()).toBe(result.updatedAt);
			await expect(repo.getSetting("empty.setting")).resolves.toEqual(result);
		});
	});

	describe("RQBv2 query API", () => {
		it("exposes db.query.systemSettings.findFirst with object-filter where clause", async () => {
			const fixedNow = new Date("2026-12-13T10:15:30.000Z");
			const db = createDb(env.DB);
			const repo = createSystemRepository({
				db,
				now: () => fixedNow,
			});

			await repo.upsertSetting("rqbv2-key", "rqbv2-value");

			const found = await db.query.systemSettings.findFirst({
				where: { key: "rqbv2-key" },
			});
			expect(found).toEqual({
				key: "rqbv2-key",
				value: "rqbv2-value",
				updatedAt: "2026-12-13T10:15:30.000Z",
			});

			const missing = await db.query.systemSettings.findFirst({
				where: { key: "missing-rqbv2-key" },
			});
			expect(missing).toBeUndefined();
		});
	});
});
