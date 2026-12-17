import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	CHUNK_RECOVERY_STORAGE_KEY,
	CHUNK_RECOVERY_WINDOW_MS,
	isChunkLoadError,
	recoverFromChunkLoadError,
	shouldAttemptChunkRecovery,
} from "@/features/pwa/pwa-chunk-recovery";

beforeEach(() => {
	sessionStorage.clear();
});

describe("isChunkLoadError", () => {
	it.each([
		"Failed to fetch dynamically imported module: https://clorindaenalerta.com/assets/MapExperience-D3-QPC3k.js",
		"error loading dynamically imported module: https://clorindaenalerta.com/assets/MapExperience-D3-QPC3k.js",
		"Importing a module script failed.",
		"ChunkLoadError: Loading chunk 42 failed.",
	])("matches %s", (message) => {
		expect(isChunkLoadError(new TypeError(message))).toBe(true);
	});

	it("does not classify unrelated errors as chunk failures", () => {
		expect(isChunkLoadError(new Error("Network request failed"))).toBe(false);
		expect(isChunkLoadError("unexpected token")).toBe(false);
	});
});

describe("shouldAttemptChunkRecovery", () => {
	it("allows the first recovery attempt", () => {
		expect(shouldAttemptChunkRecovery(null, 1_000)).toBe(true);
	});

	it("blocks re-attempts inside the reload window", () => {
		expect(
			shouldAttemptChunkRecovery(
				1_000,
				1_000 + CHUNK_RECOVERY_WINDOW_MS - 1,
			),
		).toBe(false);
	});

	it("allows a new attempt after the window expires", () => {
		expect(
			shouldAttemptChunkRecovery(
				1_000,
				1_000 + CHUNK_RECOVERY_WINDOW_MS + 1,
			),
		).toBe(true);
	});
});

describe("recoverFromChunkLoadError", () => {
	it("activates a waiting update and reloads once", async () => {
		const writeAttempt = vi.fn();
		const activateUpdate = vi.fn(async () => undefined);
		const reload = vi.fn();

		const recovered = await recoverFromChunkLoadError({
			now: () => 50_000,
			readAttempt: () => null,
			writeAttempt,
			activateUpdate,
			reload,
		});

		expect(recovered).toBe(true);
		expect(writeAttempt).toHaveBeenCalledWith(50_000);
		expect(activateUpdate).toHaveBeenCalledOnce();
		expect(reload).toHaveBeenCalledOnce();
	});

	it("persists the attempt in sessionStorage by default", async () => {
		const activateUpdate = vi.fn(async () => undefined);
		const reload = vi.fn();

		await recoverFromChunkLoadError({
			now: () => 50_000,
			activateUpdate,
			reload,
		});

		expect(sessionStorage.getItem(CHUNK_RECOVERY_STORAGE_KEY)).toBe("50000");
	});

	it("does not reload again inside the guard window", async () => {
		sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(50_000));
		const activateUpdate = vi.fn(async () => undefined);
		const reload = vi.fn();

		const recovered = await recoverFromChunkLoadError({
			now: () => 50_000 + CHUNK_RECOVERY_WINDOW_MS - 1,
			activateUpdate,
			reload,
		});

		expect(recovered).toBe(false);
		expect(activateUpdate).not.toHaveBeenCalled();
		expect(reload).not.toHaveBeenCalled();
	});

	it("still reloads if activating the service worker update fails", async () => {
		const reload = vi.fn();
		const activateUpdate = vi.fn(async () => {
			throw new Error("offline");
		});

		const recovered = await recoverFromChunkLoadError({
			now: () => 50_000,
			readAttempt: () => null,
			writeAttempt: vi.fn(),
			activateUpdate,
			reload,
		});

		expect(recovered).toBe(true);
		expect(reload).toHaveBeenCalledOnce();
	});
});
