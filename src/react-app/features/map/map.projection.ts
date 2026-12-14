import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
} from "@/features/map/map.config";

export const MERCATOR_TILE_SIZE = 512;
export const MAX_MERCATOR_LAT = 85.0511287798066;
export const DEFAULT_VIEWPORT_SIZE = {
	width: 1024,
	height: 768,
} as const;

export type ViewportBounds = readonly [number, number, number, number];

export interface ViewportSize {
	width: number;
	height: number;
}

export interface ViewportPoint {
	x: number;
	y: number;
}

export function sanitizeViewportSize(
	size?: Partial<ViewportSize> | null,
): ViewportSize {
	const width = size?.width;
	const height = size?.height;
	if (
		typeof width === "number" &&
		Number.isFinite(width) &&
		width > 0 &&
		typeof height === "number" &&
		Number.isFinite(height) &&
		height > 0
	) {
		return { width, height };
	}
	return {
		width: DEFAULT_VIEWPORT_SIZE.width,
		height: DEFAULT_VIEWPORT_SIZE.height,
	};
}

export function isValidViewportBounds(
	bounds: readonly number[] | null | undefined,
): bounds is ViewportBounds {
	if (!bounds || bounds.length !== 4) {
		return false;
	}
	const [west, south, east, north] = bounds;
	if (
		!Number.isFinite(west) ||
		!Number.isFinite(south) ||
		!Number.isFinite(east) ||
		!Number.isFinite(north)
	) {
		return false;
	}
	if (west < -180 || east > 180 || south < -90 || north > 90) {
		return false;
	}
	return south < north && west !== east;
}

function clampLatitude(lat: number): number {
	if (!Number.isFinite(lat)) {
		return 0;
	}
	return Math.min(MAX_MERCATOR_LAT, Math.max(-MAX_MERCATOR_LAT, lat));
}

function sanitizeLongitude(lng: number): number {
	if (!Number.isFinite(lng)) {
		return 0;
	}
	return Math.min(180, Math.max(-180, lng));
}

export function sanitizeCenter(
	center: readonly [number, number] | null | undefined,
	fallback: readonly [number, number] = CLORINDA_CENTER,
): readonly [number, number] {
	if (
		center &&
		center.length === 2 &&
		Number.isFinite(center[0]) &&
		Number.isFinite(center[1])
	) {
		return [sanitizeLongitude(center[0]), clampLatitude(center[1])];
	}
	return fallback;
}

export function mercatorX(lng: number): number {
	return (Number.isFinite(lng) ? lng : 0) / 360 + 0.5;
}

export function mercatorY(lat: number): number {
	const sinPhi = Math.min(
		0.999999999,
		Math.max(-0.999999999, Math.sin((clampLatitude(lat) * Math.PI) / 180)),
	);
	return 0.5 - Math.log((1 + sinPhi) / (1 - sinPhi)) / (4 * Math.PI);
}

export function unmercatorLng(mx: number): number {
	const raw = (Number.isFinite(mx) ? mx : 0.5) * 360 - 180;
	return Math.min(180, Math.max(-180, raw));
}

export function unmercatorLat(my: number): number {
	const clampedMy = Math.min(1, Math.max(0, Number.isFinite(my) ? my : 0.5));
	const n = Math.PI * (1 - 2 * clampedMy);
	return clampLatitude((Math.atan(Math.sinh(n)) * 180) / Math.PI);
}

export function projectLngLatToViewport(
	coordinates: readonly [number, number],
	center: readonly [number, number],
	zoom: number,
	bearing: number,
	size?: Partial<ViewportSize> | null,
): ViewportPoint {
	const { width, height } = sanitizeViewportSize(size);
	const safeCenter = sanitizeCenter(center);
	const safeLng = Number.isFinite(coordinates[0])
		? coordinates[0]
		: safeCenter[0];
	const safeLat = Number.isFinite(coordinates[1])
		? clampLatitude(coordinates[1])
		: safeCenter[1];
	const safeZoom = Number.isFinite(zoom)
		? Math.min(24, Math.max(0, zoom))
		: CLORINDA_DEFAULT_ZOOM;
	const safeBearing = Number.isFinite(bearing) ? bearing : 0;

	const worldSize = MERCATOR_TILE_SIZE * 2 ** safeZoom;
	const dxWorld = (mercatorX(safeLng) - mercatorX(safeCenter[0])) * worldSize;
	const dyWorld = (mercatorY(safeLat) - mercatorY(safeCenter[1])) * worldSize;

	const theta = (safeBearing * Math.PI) / 180;
	const cosTheta = Math.cos(theta);
	const sinTheta = Math.sin(theta);

	const dxScreen = dxWorld * cosTheta + dyWorld * sinTheta;
	const dyScreen = -dxWorld * sinTheta + dyWorld * cosTheta;

	return {
		x: width / 2 + dxScreen,
		y: height / 2 + dyScreen,
	};
}

export function computeMercatorViewportBounds(
	center: readonly [number, number],
	zoom: number,
	bearing: number,
	size?: Partial<ViewportSize> | null,
): ViewportBounds {
	const { width, height } = sanitizeViewportSize(size);
	const safeCenter = sanitizeCenter(center);
	const safeZoom = Number.isFinite(zoom)
		? Math.min(24, Math.max(0, zoom))
		: CLORINDA_DEFAULT_ZOOM;
	const safeBearing = Number.isFinite(bearing) ? bearing : 0;

	const worldSize = MERCATOR_TILE_SIZE * 2 ** safeZoom;
	const centerMx = mercatorX(safeCenter[0]);
	const centerMy = mercatorY(safeCenter[1]);

	const theta = (safeBearing * Math.PI) / 180;
	const cosTheta = Math.cos(theta);
	const sinTheta = Math.sin(theta);

	const halfW = width / 2;
	const halfH = height / 2;
	const screenCorners: readonly (readonly [number, number])[] = [
		[-halfW, -halfH],
		[halfW, -halfH],
		[halfW, halfH],
		[-halfW, halfH],
	];

	let minMx = Number.POSITIVE_INFINITY;
	let maxMx = Number.NEGATIVE_INFINITY;
	let minMy = Number.POSITIVE_INFINITY;
	let maxMy = Number.NEGATIVE_INFINITY;

	for (const [dxScreen, dyScreen] of screenCorners) {
		const dxWorld = dxScreen * cosTheta - dyScreen * sinTheta;
		const dyWorld = dxScreen * sinTheta + dyScreen * cosTheta;
		const mx = centerMx + dxWorld / worldSize;
		const my = centerMy + dyWorld / worldSize;
		if (mx < minMx) minMx = mx;
		if (mx > maxMx) maxMx = mx;
		if (my < minMy) minMy = my;
		if (my > maxMy) maxMy = my;
	}

	const west = unmercatorLng(minMx);
	const east = unmercatorLng(maxMx);
	const north = unmercatorLat(minMy);
	const south = unmercatorLat(maxMy);

	return [west, south, east, north];
}
