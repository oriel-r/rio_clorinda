import { describe, expect, it, vi } from "vitest";
import {
	getTargetSize,
	ImageProcessingError,
	processImageFile,
} from "./process-image";

function fakeBitmap(width: number, height: number) {
	return {
		width,
		height,
		close: vi.fn(),
	} as unknown as ImageBitmap;
}

function fakeCanvas() {
	return {
		width: 0,
		height: 0,
		getContext: vi.fn(() => ({ drawImage: vi.fn() })),
	} as unknown as HTMLCanvasElement;
}

describe("getTargetSize", () => {
	it("keeps images at or below the maximum dimension", () => {
		expect(getTargetSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
		expect(getTargetSize(1600, 900, 1600)).toEqual({
			width: 1600,
			height: 900,
		});
	});

	it("scales landscape and portrait images down preserving aspect ratio", () => {
		expect(getTargetSize(4000, 3000, 1600)).toEqual({
			width: 1600,
			height: 1200,
		});
		expect(getTargetSize(3000, 4000, 1600)).toEqual({
			width: 1200,
			height: 1600,
		});
	});

	it("rejects invalid dimensions", () => {
		expect(() => getTargetSize(0, 100)).toThrow(ImageProcessingError);
		expect(() => getTargetSize(Number.NaN, 100)).toThrow(
			ImageProcessingError,
		);
	});
});

describe("processImageFile", () => {
	it("converts a photo to a resized webp file", async () => {
		const bitmap = fakeBitmap(4000, 3000);
		const createCanvas = vi.fn((width: number, height: number) => {
			const canvas = fakeCanvas();
			canvas.width = width;
			canvas.height = height;
			return canvas;
		});
		const encode = vi.fn(async (_canvas: HTMLCanvasElement, type: string) =>
			type === "image/webp" ? new Blob(["webp"], { type }) : null,
		);
		const file = new File(["jpeg"], "calle inundada.jpeg", {
			type: "image/jpeg",
		});

		const result = await processImageFile(file, {}, {
			decode: async () => bitmap,
			createCanvas,
			encode,
		});

		expect(result.type).toBe("image/webp");
		expect(result.name).toBe("calle inundada.webp");
		expect(createCanvas).toHaveBeenCalledWith(1600, 1200);
		expect(bitmap.close).toHaveBeenCalledTimes(1);
	});

	it("falls back to jpeg when webp encoding is unavailable", async () => {
		const encode = vi.fn(async (_canvas: HTMLCanvasElement, type: string) =>
			type === "image/jpeg" ? new Blob(["jpeg"], { type }) : null,
		);
		const result = await processImageFile(
			new File(["png"], "foto.png", { type: "image/png" }),
			{},
			{
				decode: async () => fakeBitmap(100, 100),
				createCanvas: () => fakeCanvas(),
				encode,
			},
		);

		expect(result.type).toBe("image/jpeg");
		expect(result.name).toBe("foto.jpg");
	});

	it("rejects non-image files and undecodable images", async () => {
		await expect(
			processImageFile(new File(["x"], "nota.txt", { type: "text/plain" })),
		).rejects.toThrow("El archivo no es una imagen");

		await expect(
			processImageFile(
				new File(["heic"], "foto.heic", { type: "image/heic" }),
				{},
				{
					decode: async () => {
						throw new Error("unsupported");
					},
				},
			),
		).rejects.toThrow(ImageProcessingError);
	});
});
