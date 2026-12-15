import {
	MARKER_TYPE_META,
} from "@/features/markers/marker-types";
import { MARKER_TYPES, type MarkerType } from "../../../shared/markers";

export const MARKER_ICON_IMAGE_SIZE = 96;

export function getMarkerIconImageId(type: MarkerType): string {
	return `marker-icon-${type}`;
}

function extractSvgInner(rawSvg: string): string {
	const match = rawSvg.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
	return (match ? match[1] : rawSvg).replaceAll("currentColor", "#ffffff");
}

export function buildMarkerIconSvg(
	rawSvg: string,
	colorHex: string,
	size: number = MARKER_ICON_IMAGE_SIZE,
): string {
	const center = size / 2;
	const radius = center - size * 0.052;
	const iconSize = size * 0.54;
	const offset = (size - iconSize) / 2;
	const scale = iconSize / 24;
	const inner = extractSvgInner(rawSvg);
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
		`viewBox="0 0 ${size} ${size}">` +
		`<circle cx="${center}" cy="${center}" r="${radius}" fill="${colorHex}" ` +
		`stroke="#ffffff" stroke-width="${size * 0.052}"/>` +
		`<g transform="translate(${offset} ${offset}) scale(${scale})" fill="#ffffff">${inner}</g>` +
		`</svg>`
	);
}

export function buildMarkerIconFragment(
	rawSvg: string,
	size: number = 24,
): string {
	const inner = extractSvgInner(rawSvg);
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
		`viewBox="0 0 24 24" fill="#ffffff">${inner}</svg>`
	);
}

export type MarkerSvgImageLoader = (svg: string) => Promise<HTMLImageElement>;

const loadSvgImage: MarkerSvgImageLoader = (svg) =>
	new Promise<HTMLImageElement>((resolve, reject) => {
		const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const image = new Image();
		image.onload = () => {
			URL.revokeObjectURL(url);
			resolve(image);
		};
		image.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error("No se pudo cargar el ícono del marcador"));
		};
		image.src = url;
	});

const imageCache = new Map<MarkerType, Promise<HTMLImageElement>>();

export function loadMarkerIconImage(
	type: MarkerType,
	loader: MarkerSvgImageLoader = loadSvgImage,
): Promise<HTMLImageElement> {
	const cached = imageCache.get(type);
	if (cached) {
		return cached;
	}
	const meta = MARKER_TYPE_META[type];
	const promise = loader(buildMarkerIconSvg(meta.iconSvgRaw, meta.colorHex));
	imageCache.set(type, promise);
	promise.catch(() => {
		imageCache.delete(type);
	});
	return promise;
}

export interface MarkerIconImageMap {
	hasImage: (id: string) => boolean;
	addImage: (
		id: string,
		image: HTMLImageElement,
		options?: { pixelRatio?: number },
	) => unknown;
}

export async function registerMarkerIconImages(
	map: MarkerIconImageMap,
	loadImage: (
		type: MarkerType,
	) => Promise<HTMLImageElement> = loadMarkerIconImage,
): Promise<void> {
	if (typeof map.hasImage !== "function" || typeof map.addImage !== "function") {
		return;
	}
	await Promise.all(
		MARKER_TYPES.map(async (type) => {
			const id = getMarkerIconImageId(type);
			if (map.hasImage(id)) {
				return;
			}
			try {
				const image = await loadImage(type);
				if (!map.hasImage(id)) {
					map.addImage(id, image, { pixelRatio: 2 });
				}
			} catch (error) {
				console.warn(
					`[rio-clorinda] No se pudo cargar el ícono del marcador ${type}`,
					error,
				);
			}
		}),
	);
}
