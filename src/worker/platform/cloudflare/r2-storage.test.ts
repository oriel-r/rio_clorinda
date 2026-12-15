import { describe, expect, it } from "vitest";
import {
	createR2MediaStorage,
	MARKER_IMAGE_CACHE_CONTROL,
} from "./r2-storage";

describe("createR2MediaStorage", () => {
	it("stores marker images with immutable CDN caching by default", async () => {
		let capturedKey: string | undefined;
		let capturedOptions: R2PutOptions | undefined;
		const bucket = {
			put: async (key: string, _body: unknown, options: R2PutOptions) => {
				capturedKey = key;
				capturedOptions = options;
				return {} as R2Object;
			},
		} as unknown as R2Bucket;

		const storage = createR2MediaStorage(bucket);
		await storage.put(
			"markers/marker-1/image-1.webp",
			new Blob(["fake-webp-bytes"]).stream(),
			"image/webp",
		);

		expect(capturedKey).toBe("markers/marker-1/image-1.webp");
		expect(capturedOptions?.httpMetadata).toEqual({
			contentType: "image/webp",
			cacheControl: MARKER_IMAGE_CACHE_CONTROL,
		});
		expect(MARKER_IMAGE_CACHE_CONTROL).toBe(
			"public, max-age=31536000, immutable",
		);
	});
});
