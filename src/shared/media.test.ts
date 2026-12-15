import { describe, expect, it } from "vitest";
import {
	ALLOWED_IMAGE_CONTENT_TYPES,
	MAX_IMAGE_SIZE_BYTES,
	MAX_MARKER_IMAGES,
	markerImageInputSchema,
	pendingImageKeySchema,
	presignedUploadRequestSchema,
} from "./media";

const UUID = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60";

describe("media constants", () => {
	it("limits markers to three webp/jpeg images up to the max size", () => {
		expect(MAX_MARKER_IMAGES).toBe(3);
		expect(ALLOWED_IMAGE_CONTENT_TYPES).toEqual(["image/webp", "image/jpeg"]);
		expect(MAX_IMAGE_SIZE_BYTES).toBe(5 * 1024 * 1024);
	});
});

describe("pendingImageKeySchema", () => {
	it("accepts server-generated pending keys", () => {
		expect(pendingImageKeySchema.safeParse(`pending/${UUID}.webp`).success).toBe(
			true,
		);
		expect(pendingImageKeySchema.safeParse(`pending/${UUID}.jpg`).success).toBe(
			true,
		);
	});

	it("rejects final keys, paths and non-image extensions", () => {
		for (const key of [
			`markers/${UUID}/${UUID}.webp`,
			`pending/${UUID}.png`,
			`pending/../${UUID}.webp`,
			"pending/not-a-uuid.webp",
			"evil.webp",
		]) {
			expect(pendingImageKeySchema.safeParse(key).success).toBe(false);
		}
	});
});

describe("markerImageInputSchema", () => {
	it("requires the key extension to match the content type", () => {
		expect(
			markerImageInputSchema.safeParse({
				key: `pending/${UUID}.webp`,
				contentType: "image/webp",
			}).success,
		).toBe(true);
		expect(
			markerImageInputSchema.safeParse({
				key: `pending/${UUID}.jpg`,
				contentType: "image/webp",
			}).success,
		).toBe(false);
		expect(
			markerImageInputSchema.safeParse({
				key: `pending/${UUID}.png`,
				contentType: "image/png",
			}).success,
		).toBe(false);
	});
});

describe("presignedUploadRequestSchema", () => {
	it("accepts up to three processed image uploads", () => {
		const items = Array.from({ length: MAX_MARKER_IMAGES }, () => ({
			contentType: "image/webp" as const,
			sizeBytes: 1024,
		}));
		expect(presignedUploadRequestSchema.safeParse({ items }).success).toBe(
			true,
		);
	});

	it("rejects empty batches, more than three items and oversize files", () => {
		expect(presignedUploadRequestSchema.safeParse({ items: [] }).success).toBe(
			false,
		);
		expect(
			presignedUploadRequestSchema.safeParse({
				items: Array.from({ length: MAX_MARKER_IMAGES + 1 }, () => ({
					contentType: "image/webp" as const,
					sizeBytes: 1024,
				})),
			}).success,
		).toBe(false);
		expect(
			presignedUploadRequestSchema.safeParse({
				items: [{ contentType: "image/webp", sizeBytes: MAX_IMAGE_SIZE_BYTES + 1 }],
			}).success,
		).toBe(false);
		expect(
			presignedUploadRequestSchema.safeParse({
				items: [{ contentType: "image/png", sizeBytes: 1024 }],
			}).success,
		).toBe(false);
	});
});
