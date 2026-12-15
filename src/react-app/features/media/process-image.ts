import {
	IMAGE_WEBP_QUALITY,
	MAX_IMAGE_DIMENSION_PX,
} from "../../../shared/media";

export class ImageProcessingError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ImageProcessingError";
	}
}

export interface ImageSize {
	width: number;
	height: number;
}

export function getTargetSize(
	width: number,
	height: number,
	maxDimension: number = MAX_IMAGE_DIMENSION_PX,
): ImageSize {
	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width <= 0 ||
		height <= 0
	) {
		throw new ImageProcessingError("No se pudo leer el tamaño de la imagen");
	}
	const largest = Math.max(width, height);
	if (largest <= maxDimension) {
		return { width: Math.round(width), height: Math.round(height) };
	}
	const scale = maxDimension / largest;
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale)),
	};
}

export interface ProcessImageDeps {
	decode?: (file: Blob) => Promise<ImageBitmap>;
	createCanvas?: (width: number, height: number) => HTMLCanvasElement;
	encode?: (
		canvas: HTMLCanvasElement,
		contentType: string,
		quality: number,
	) => Promise<Blob | null>;
}

export interface ProcessImageOptions {
	maxDimension?: number;
	webpQuality?: number;
	jpegQuality?: number;
}

async function decodeImageFile(file: Blob): Promise<ImageBitmap> {
	try {
		return await createImageBitmap(file, {
			imageOrientation: "from-image",
		});
	} catch {
		return createImageBitmap(file);
	}
}

function encodeCanvas(
	canvas: HTMLCanvasElement,
	contentType: string,
	quality: number,
): Promise<Blob | null> {
	return new Promise((resolve) => {
		canvas.toBlob((blob) => resolve(blob), contentType, quality);
	});
}

function processedFileName(file: Blob, extension: string): string {
	const originalName = file instanceof File ? file.name : "foto";
	const baseName =
		originalName.replace(/\.[^.]*$/, "").trim() || "foto";
	return `${baseName}.${extension}`;
}

export async function processImageFile(
	file: Blob,
	options: ProcessImageOptions = {},
	deps: ProcessImageDeps = {},
): Promise<File> {
	if (!file.type.startsWith("image/")) {
		throw new ImageProcessingError("El archivo no es una imagen");
	}

	const decode = deps.decode ?? decodeImageFile;
	const createCanvas =
		deps.createCanvas ??
		((width: number, height: number) => {
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			return canvas;
		});
	const encode = deps.encode ?? encodeCanvas;

	let bitmap: ImageBitmap;
	try {
		bitmap = await decode(file);
	} catch {
		throw new ImageProcessingError(
			"No se pudo procesar la imagen. Probá con otra foto.",
		);
	}

	try {
		const target = getTargetSize(
			bitmap.width,
			bitmap.height,
			options.maxDimension ?? MAX_IMAGE_DIMENSION_PX,
		);
		const canvas = createCanvas(target.width, target.height);
		const context = canvas.getContext("2d");
		if (!context) {
			throw new ImageProcessingError(
				"No se pudo procesar la imagen. Probá con otra foto.",
			);
		}
		context.drawImage(bitmap, 0, 0, target.width, target.height);

		let blob = await encode(
			canvas,
			"image/webp",
			options.webpQuality ?? IMAGE_WEBP_QUALITY,
		);
		if (!blob || blob.type !== "image/webp") {
			blob = await encode(canvas, "image/jpeg", options.jpegQuality ?? 0.85);
		}
		if (!blob || (blob.type !== "image/webp" && blob.type !== "image/jpeg")) {
			throw new ImageProcessingError(
				"No se pudo procesar la imagen. Probá con otra foto.",
			);
		}

		const extension = blob.type === "image/webp" ? "webp" : "jpg";
		return new File([blob], processedFileName(file, extension), {
			type: blob.type,
			lastModified: Date.now(),
		});
	} finally {
		bitmap.close?.();
	}
}
