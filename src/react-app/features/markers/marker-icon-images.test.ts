import { describe, expect, it, vi } from "vitest";
import { MARKER_TYPE_META } from "./marker-types";
import {
	buildMarkerIconFragment,
	buildMarkerIconSvg,
	getMarkerIconImageId,
	registerMarkerIconImages,
} from "./marker-icon-images";
import { MARKER_TYPES } from "../../../shared/markers";

const RAW_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" width="1.2em" height="1.2em" viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';

describe("buildMarkerIconSvg", () => {
	it("wraps the icon path in a colored circle with a white ring", () => {
		const svg = buildMarkerIconSvg(RAW_SVG, "#2563eb");
		expect(svg).toContain('width="96"');
		expect(svg).toContain('fill="#2563eb"');
		expect(svg).toContain('stroke="#ffffff"');
		expect(svg).toContain('fill="#ffffff"');
		expect(svg).not.toContain("currentColor");
		expect(svg).toContain('d="M4 4h16v16H4z"');
		expect(svg).toContain("<g transform=");
	});

	it("scales the icon group to the reference 24 viewBox", () => {
		const svg = buildMarkerIconSvg(RAW_SVG, "#dc2626", 96);
		expect(svg).toContain("scale(2.16)");
	});
});

describe("buildMarkerIconFragment", () => {
	it("returns a standalone white icon svg at the requested size", () => {
		const svg = buildMarkerIconFragment(RAW_SVG, 24);
		expect(svg).toContain('width="24"');
		expect(svg).toContain('viewBox="0 0 24 24"');
		expect(svg).not.toContain("currentColor");
		expect(svg).toContain('d="M4 4h16v16H4z"');
	});
});

describe("marker type raw icons", () => {
	it("provides a raw svg string for every marker type", () => {
		for (const type of MARKER_TYPES) {
			expect(typeof MARKER_TYPE_META[type].iconSvgRaw).toBe("string");
			expect(MARKER_TYPE_META[type].iconSvgRaw).toContain("<svg");
		}
	});
});

describe("registerMarkerIconImages", () => {
	const fakeImage = {} as HTMLImageElement;

	it("registers one image per type at pixelRatio 2", async () => {
		const loadImage = vi.fn(async () => fakeImage);
		const addImage = vi.fn();
		const hasImage = vi.fn(() => false);

		await registerMarkerIconImages({ hasImage, addImage }, loadImage);

		for (const type of MARKER_TYPES) {
			expect(loadImage).toHaveBeenCalledWith(type);
			expect(addImage).toHaveBeenCalledWith(
				getMarkerIconImageId(type),
				fakeImage,
				{ pixelRatio: 2 },
			);
		}
		expect(addImage).toHaveBeenCalledTimes(MARKER_TYPES.length);
	});

	it("skips types already registered on the map", async () => {
		const loadImage = vi.fn(async () => fakeImage);
		const addImage = vi.fn();
		const hasImage = vi.fn(() => true);

		await registerMarkerIconImages({ hasImage, addImage }, loadImage);

		expect(loadImage).not.toHaveBeenCalled();
		expect(addImage).not.toHaveBeenCalled();
	});

	it("tolerates a map without image support", async () => {
		await expect(
			registerMarkerIconImages(
				{} as never,
				async () => fakeImage,
			),
		).resolves.toBeUndefined();
	});

	it("continues with the remaining types when one icon fails to load", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const loadImage = vi.fn(async (type: string) => {
			if (type === "arbol-caido") {
				throw new Error("boom");
			}
			return fakeImage;
		});
		const addImage = vi.fn();

		await registerMarkerIconImages(
			{ hasImage: () => false, addImage },
			loadImage,
		);

		expect(addImage).toHaveBeenCalledTimes(MARKER_TYPES.length - 1);
		expect(addImage).not.toHaveBeenCalledWith(
			"marker-icon-arbol-caido",
			expect.anything(),
			expect.anything(),
		);
		warn.mockRestore();
	});
});
