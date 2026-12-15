import { describe, expect, it } from "vitest";
import { resolveMarkerImageUrl } from "./markers.service";

const IMAGE = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
	markerId: "1c2b3d4e-5f60-4b7e-9d0a-1c2b3d4e5f60",
	key: "markers/1c2b3d4e-5f60-4b7e-9d0a-1c2b3d4e5f60/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.webp",
};

describe("resolveMarkerImageUrl", () => {
	it("falls back to the Worker proxy route without a public base URL", () => {
		expect(resolveMarkerImageUrl(IMAGE)).toBe(
			`/api/markers/${IMAGE.markerId}/images/${IMAGE.id}`,
		);
		expect(resolveMarkerImageUrl(IMAGE, "  ")).toBe(
			`/api/markers/${IMAGE.markerId}/images/${IMAGE.id}`,
		);
	});

	it("builds the public URL from the key when a base URL is configured", () => {
		expect(
			resolveMarkerImageUrl(IMAGE, "https://media.example.com/"),
		).toBe(`https://media.example.com/${IMAGE.key}`);
	});
});
