import { describe, expect, it } from "vitest";
import {
	createR2UploadPresigner,
	getR2PresignerConfig,
} from "./r2-presigner";

const CONFIG = {
	accountId: "account123",
	accessKeyId: "access-key",
	secretAccessKey: "secret-key",
	bucket: "clorinda-en-alerta-media",
};

describe("getR2PresignerConfig", () => {
	it("returns null when any S3 credential is missing", () => {
		expect(getR2PresignerConfig({})).toBeNull();
		expect(
			getR2PresignerConfig({
				accountId: "account123",
				accessKeyId: "access-key",
			}),
		).toBeNull();
	});

	it("defaults the bucket name when not configured", () => {
		expect(
			getR2PresignerConfig({
				accountId: "account123",
				accessKeyId: "access-key",
				secretAccessKey: "secret-key",
			}),
		).toMatchObject({ bucket: "clorinda-en-alerta-media" });
	});
});

describe("createR2UploadPresigner", () => {
	it("creates a short-lived PUT URL for the R2 S3 endpoint with signed content type", async () => {
		const now = new Date("2026-12-15T12:00:00.000Z");
		const presigner = createR2UploadPresigner(CONFIG, { now: () => now });
		const key = "pending/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.webp";

		const signed = await presigner.presignPut({
			key,
			contentType: "image/webp",
		});

		const url = new URL(signed.url);
		expect(url.hostname).toBe("account123.r2.cloudflarestorage.com");
		expect(url.pathname).toBe(`/clorinda-en-alerta-media/${key}`);
		expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
		expect(url.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
		expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");
		expect(url.searchParams.get("X-Amz-Signature")).toEqual(expect.any(String));
		expect(signed.expiresAt.toISOString()).toBe("2026-12-15T12:10:00.000Z");
	});

	it("honours a custom expiry", async () => {
		const presigner = createR2UploadPresigner(CONFIG);
		const signed = await presigner.presignPut({
			key: "pending/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.jpg",
			contentType: "image/jpeg",
			expiresInSeconds: 60,
		});
		expect(new URL(signed.url).searchParams.get("X-Amz-Expires")).toBe("60");
	});
});
