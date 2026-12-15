import { describe, expect, it, vi } from "vitest";
import {
	createMediaService,
	MediaNotConfiguredError,
} from "./media.service";

const IMAGE_ID = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60";

describe("createMediaService", () => {
	it("generates pending keys and signed PUT urls per item", async () => {
		const presignPut = vi.fn(async ({ key }: { key: string }) => ({
			url: `https://storage.example/${key}?signature=ok`,
			expiresAt: new Date("2026-12-15T12:10:00.000Z"),
		}));
		const service = createMediaService(
			{ presignPut },
			{ generateId: () => IMAGE_ID },
		);

		const result = await service.requestUploads({
			items: [
				{ contentType: "image/webp", sizeBytes: 100 },
				{ contentType: "image/jpeg", sizeBytes: 200 },
			],
		});

		expect(result.uploads).toEqual([
			{
				key: `pending/${IMAGE_ID}.webp`,
				url: `https://storage.example/pending/${IMAGE_ID}.webp?signature=ok`,
				method: "PUT",
				contentType: "image/webp",
				expiresAt: "2026-12-15T12:10:00.000Z",
			},
			{
				key: `pending/${IMAGE_ID}.jpg`,
				url: `https://storage.example/pending/${IMAGE_ID}.jpg?signature=ok`,
				method: "PUT",
				contentType: "image/jpeg",
				expiresAt: "2026-12-15T12:10:00.000Z",
			},
		]);
		expect(presignPut).toHaveBeenCalledTimes(2);
	});

	it("throws MediaNotConfiguredError when no presigner is available", async () => {
		const service = createMediaService(null);
		await expect(
			service.requestUploads({
				items: [{ contentType: "image/webp", sizeBytes: 100 }],
			}),
		).rejects.toBeInstanceOf(MediaNotConfiguredError);
	});
});
