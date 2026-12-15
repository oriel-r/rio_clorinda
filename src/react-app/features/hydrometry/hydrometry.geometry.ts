import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
} from "@/features/map/map.config";
import {
	computeMercatorViewportBounds,
	DEFAULT_VIEWPORT_SIZE,
	isValidViewportBounds,
	MAX_MERCATOR_LAT,
	MERCATOR_TILE_SIZE,
	projectLngLatToViewport,
	sanitizeCenter,
	sanitizeViewportSize,
	type ViewportBounds,
	type ViewportPoint,
	type ViewportSize,
} from "@/features/map/map.projection";

export {
	computeMercatorViewportBounds,
	DEFAULT_VIEWPORT_SIZE,
	isValidViewportBounds,
	MAX_MERCATOR_LAT,
	MERCATOR_TILE_SIZE,
	projectLngLatToViewport,
	sanitizeViewportSize,
	type ViewportBounds,
	type ViewportPoint,
	type ViewportSize,
};

export type ViewportEdge = "top" | "right" | "bottom" | "left";

export interface EdgeClampPadding {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export interface HudExclusionRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

// Clears top-right layers/settings controls, bottom-right MapControls (66px wide), and bottom-left AttributionControl (~40px tall).
export const DEFAULT_EDGE_CLAMP_PADDING: EdgeClampPadding = {
	top: 24,
	right: 80,
	bottom: 52,
	left: 24,
};

export const DEFAULT_EDGE_INDICATOR_MIN_GAP = 48;
export const DEFAULT_HORIZONTAL_EDGE_MIN_GAP = 148;
export const DEFAULT_VERTICAL_EDGE_MIN_GAP = 52;
export const DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH = 72;
export const DEFAULT_VERTICAL_EDGE_HALF_HEIGHT = 22;
const HUD_EXCLUSION_MARGIN = 12;
const INDICATOR_FOOTPRINT_GAP = 4;
const INDICATOR_FOOTPRINT_GAP_TIGHT = 1;

export interface EdgeFootprintOptions {
	horizontalHalfWidth?: number;
	verticalHalfHeight?: number;
}

export interface DeoverlapOptions extends EdgeFootprintOptions {
	minGap?: number;
	horizontalMinGap?: number;
	verticalMinGap?: number;
	exclusionRects?: readonly HudExclusionRect[];
}

export interface ClampedEdgePoint {
	x: number;
	y: number;
	edge: ViewportEdge;
	bearingDeg: number;
}

export interface HydrometryViewportSnapshot {
	center?: readonly [number, number];
	zoom?: number;
	bearing?: number;
	bounds?: ViewportBounds;
	containerSize?: Partial<ViewportSize> | null;
}

export interface StationCoordinateLike {
	readonly id: string;
	readonly coordinates: readonly [number, number];
}

export interface InBoundsStationPoint<T extends StationCoordinateLike> {
	station: T;
	x: number;
	y: number;
}

export interface OutOfBoundsStationIndicator<T extends StationCoordinateLike>
	extends ClampedEdgePoint {
	station: T;
}

export interface PartitionedStationsResult<T extends StationCoordinateLike> {
	inBounds: InBoundsStationPoint<T>[];
	outOfBounds: OutOfBoundsStationIndicator<T>[];
	effectiveSize: ViewportSize;
	effectiveBounds: ViewportBounds;
}

const EDGE_PRIORITY: Record<ViewportEdge, number> = {
	top: 0,
	bottom: 1,
	right: 2,
	left: 3,
};

export function isPointInViewportBounds(
	coordinates: readonly [number, number],
	bounds: readonly [number, number, number, number],
): boolean {
	const [lng, lat] = coordinates;
	const [west, south, east, north] = bounds;
	if (
		!Number.isFinite(lng) ||
		!Number.isFinite(lat) ||
		!Number.isFinite(west) ||
		!Number.isFinite(south) ||
		!Number.isFinite(east) ||
		!Number.isFinite(north) ||
		south > north
	) {
		return false;
	}
	if (west <= east) {
		return lng >= west && lng <= east && lat >= south && lat <= north;
	}
	return (lng >= west || lng <= east) && lat >= south && lat <= north;
}

export function resolveClampBox(
	size?: Partial<ViewportSize> | null,
	padding?: Partial<EdgeClampPadding>,
): { xMin: number; xMax: number; yMin: number; yMax: number } {
	const { width, height } = sanitizeViewportSize(size);
	const rawTop =
		typeof padding?.top === "number" &&
		Number.isFinite(padding.top) &&
		padding.top >= 0
			? padding.top
			: DEFAULT_EDGE_CLAMP_PADDING.top;
	const rawRight =
		typeof padding?.right === "number" &&
		Number.isFinite(padding.right) &&
		padding.right >= 0
			? padding.right
			: DEFAULT_EDGE_CLAMP_PADDING.right;
	const rawBottom =
		typeof padding?.bottom === "number" &&
		Number.isFinite(padding.bottom) &&
		padding.bottom >= 0
			? padding.bottom
			: DEFAULT_EDGE_CLAMP_PADDING.bottom;
	const rawLeft =
		typeof padding?.left === "number" &&
		Number.isFinite(padding.left) &&
		padding.left >= 0
			? padding.left
			: DEFAULT_EDGE_CLAMP_PADDING.left;

	let left = rawLeft;
	let right = rawRight;
	if (left + right >= width - 2) {
		const maxTotalX = Math.max(0, width - 2);
		const sumX = left + right;
		if (sumX > 0) {
			left = (left / sumX) * maxTotalX;
			right = (right / sumX) * maxTotalX;
		} else {
			left = maxTotalX / 2;
			right = maxTotalX / 2;
		}
	}

	let top = rawTop;
	let bottom = rawBottom;
	if (top + bottom >= height - 2) {
		const maxTotalY = Math.max(0, height - 2);
		const sumY = top + bottom;
		if (sumY > 0) {
			top = (top / sumY) * maxTotalY;
			bottom = (bottom / sumY) * maxTotalY;
		} else {
			top = maxTotalY / 2;
			bottom = maxTotalY / 2;
		}
	}

	return {
		xMin: left,
		xMax: Math.max(left, width - right),
		yMin: top,
		yMax: Math.max(top, height - bottom),
	};
}

export function resolveDefaultTopLeftHudExclusion(
	size?: Partial<ViewportSize> | null,
	expanded: boolean = true,
	fontScale: number = 1,
): HudExclusionRect {
	const { width, height } = sanitizeViewportSize(size);
	const scale =
		typeof fontScale === "number" &&
		Number.isFinite(fontScale) &&
		fontScale > 0
			? fontScale
			: 1;
	const left = 12 * scale;
	const top = 12 * scale;

	if (width < 640) {
		const panelWidth = Math.min(
			Math.max(160 * scale, width - 24 * scale),
			Math.max(0, width - 24 * scale),
		);
		const maxExpandedHeight = Math.max(
			96 * scale,
			Math.min(352 * scale, Math.round(height * 0.55)),
		);
		const panelHeight = expanded ? maxExpandedHeight : 64 * scale;
		return {
			left,
			top,
			right: left + panelWidth,
			bottom: top + panelHeight,
		};
	}

	const panelWidth = 320 * scale;
	const maxExpandedHeight = Math.max(120 * scale, height - 128 * scale);
	const panelHeight = expanded
		? Math.min(356 * scale, maxExpandedHeight)
		: 68 * scale;
	return {
		left,
		top,
		right: left + panelWidth,
		bottom: top + panelHeight,
	};
}

function isValidExclusionRect(rect: HudExclusionRect): boolean {
	return (
		Number.isFinite(rect.left) &&
		Number.isFinite(rect.top) &&
		Number.isFinite(rect.right) &&
		Number.isFinite(rect.bottom) &&
		rect.left <= rect.right &&
		rect.top <= rect.bottom
	);
}

function sanitizeFootprintValue(value: number | undefined): number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0
		? value
		: 0;
}

function getIndicatorFootprint(
	x: number,
	y: number,
	edge: ViewportEdge,
	horizontalHalfWidth: number,
	verticalHalfHeight: number,
): HudExclusionRect {
	if (horizontalHalfWidth === 0 && verticalHalfHeight === 0) {
		return { left: x, top: y, right: x, bottom: y };
	}
	switch (edge) {
		case "top":
			return {
				left: x - horizontalHalfWidth,
				top: y,
				right: x + horizontalHalfWidth,
				bottom: y + verticalHalfHeight * 2,
			};
		case "bottom":
			return {
				left: x - horizontalHalfWidth,
				top: y - verticalHalfHeight * 2,
				right: x + horizontalHalfWidth,
				bottom: y,
			};
		case "left":
			return {
				left: x,
				top: y - verticalHalfHeight,
				right: x + horizontalHalfWidth * 2,
				bottom: y + verticalHalfHeight,
			};
		case "right":
			return {
				left: x - horizontalHalfWidth * 2,
				top: y - verticalHalfHeight,
				right: x,
				bottom: y + verticalHalfHeight,
			};
	}
}

function indicatorOverlapsRect(
	x: number,
	y: number,
	edge: ViewportEdge,
	rect: HudExclusionRect,
	horizontalHalfWidth: number,
	verticalHalfHeight: number,
): boolean {
	const footprint = getIndicatorFootprint(
		x,
		y,
		edge,
		horizontalHalfWidth,
		verticalHalfHeight,
	);
	return (
		footprint.right >= rect.left &&
		footprint.left <= rect.right &&
		footprint.bottom >= rect.top &&
		footprint.top <= rect.bottom
	);
}

function clampEdgeCoordinate(
	value: number,
	min: number,
	max: number,
): number {
	return Math.min(max, Math.max(min, value));
}

function resolveHorizontalBounds(
	box: { xMin: number; xMax: number; yMin: number; yMax: number },
	horizontalHalfWidth: number,
): { hMin: number; hMax: number } {
	const hMin = Math.min(box.xMax, box.xMin + horizontalHalfWidth);
	const hMax = Math.max(hMin, box.xMax - horizontalHalfWidth);
	return { hMin, hMax };
}

function resolveVerticalBounds(
	box: { xMin: number; xMax: number; yMin: number; yMax: number },
	verticalHalfHeight: number,
): { vMin: number; vMax: number } {
	const vMin = Math.min(box.yMax, box.yMin + verticalHalfHeight);
	const vMax = Math.max(vMin, box.yMax - verticalHalfHeight);
	return { vMin, vMax };
}

function applyExclusionRects(
	x: number,
	y: number,
	edge: ViewportEdge,
	box: { xMin: number; xMax: number; yMin: number; yMax: number },
	exclusionRects?: readonly HudExclusionRect[],
	footprint?: EdgeFootprintOptions,
): { x: number; y: number; edge: ViewportEdge } {
	const hHalf = sanitizeFootprintValue(footprint?.horizontalHalfWidth);
	const vHalf = sanitizeFootprintValue(footprint?.verticalHalfHeight);
	const { hMin, hMax } = resolveHorizontalBounds(box, hHalf);
	const { vMin, vMax } = resolveVerticalBounds(box, vHalf);
	const initialX =
		edge === "top" || edge === "bottom"
			? clampEdgeCoordinate(x, hMin, hMax)
			: clampEdgeCoordinate(x, box.xMin, box.xMax);
	const initialY =
		edge === "left" || edge === "right"
			? clampEdgeCoordinate(y, vMin, vMax)
			: clampEdgeCoordinate(y, box.yMin, box.yMax);

	if (!exclusionRects || exclusionRects.length === 0) {
		return { x: initialX, y: initialY, edge };
	}

	const validRects = exclusionRects.filter(isValidExclusionRect);
	if (validRects.length === 0) {
		return { x: initialX, y: initialY, edge };
	}

	const overlapsAny = (
		cx: number,
		cy: number,
		cEdge: ViewportEdge,
		extraHalfWidth = hHalf,
		extraHalfHeight = vHalf,
	): boolean =>
		validRects.some((rect) =>
			indicatorOverlapsRect(cx, cy, cEdge, rect, extraHalfWidth, extraHalfHeight),
		);

	if (!overlapsAny(initialX, initialY, edge)) {
		return { x: initialX, y: initialY, edge };
	}

	const sameEdgeCandidates: Array<{ x: number; y: number; edge: ViewportEdge }> =
		[];
	for (const rect of validRects) {
		if (edge === "top" || edge === "bottom") {
			const rightX = rect.right + HUD_EXCLUSION_MARGIN + hHalf;
			if (rightX <= hMax) {
				sameEdgeCandidates.push({
					x: clampEdgeCoordinate(rightX, hMin, hMax),
					y: initialY,
					edge,
				});
			}
			const leftX = rect.left - HUD_EXCLUSION_MARGIN - hHalf;
			if (leftX >= hMin) {
				sameEdgeCandidates.push({
					x: clampEdgeCoordinate(leftX, hMin, hMax),
					y: initialY,
					edge,
				});
			}
		} else {
			const bottomY = rect.bottom + HUD_EXCLUSION_MARGIN + vHalf;
			if (bottomY <= vMax) {
				sameEdgeCandidates.push({
					x: initialX,
					y: clampEdgeCoordinate(bottomY, vMin, vMax),
					edge,
				});
			}
			const topY = rect.top - HUD_EXCLUSION_MARGIN - vHalf;
			if (topY >= vMin) {
				sameEdgeCandidates.push({
					x: initialX,
					y: clampEdgeCoordinate(topY, vMin, vMax),
					edge,
				});
			}
		}
	}

	const validSameEdge = sameEdgeCandidates.filter(
		(candidate) => !overlapsAny(candidate.x, candidate.y, candidate.edge),
	);
	if (validSameEdge.length > 0) {
		validSameEdge.sort((a, b) => {
			const distA = Math.hypot(a.x - initialX, a.y - initialY);
			const distB = Math.hypot(b.x - initialX, b.y - initialY);
			if (Math.abs(distA - distB) > 1e-6) {
				return distA - distB;
			}
			return b.x - a.x || b.y - a.y;
		});
		return validSameEdge[0];
	}

	// Narrow viewports where the HUD covers the entire starting edge (e.g., mobile top edge):
	// shift cleanly onto an unobstructed perimeter edge.
	const fallbackCandidates: Array<{ x: number; y: number; edge: ViewportEdge }> =
		[];
	const sideYCoords = new Set<number>([
		clampEdgeCoordinate(initialY, vMin, vMax),
		vMin,
		vMax,
	]);
	const horizXCoords = new Set<number>([
		clampEdgeCoordinate(initialX, hMin, hMax),
		hMin,
		hMax,
	]);

	for (const rect of validRects) {
		const rightX = rect.right + HUD_EXCLUSION_MARGIN + hHalf;
		if (rightX <= hMax) {
			horizXCoords.add(clampEdgeCoordinate(rightX, hMin, hMax));
		}
		const leftX = rect.left - HUD_EXCLUSION_MARGIN - hHalf;
		if (leftX >= hMin) {
			horizXCoords.add(clampEdgeCoordinate(leftX, hMin, hMax));
		}
		const bottomY = rect.bottom + HUD_EXCLUSION_MARGIN + vHalf;
		if (bottomY <= vMax) {
			sideYCoords.add(clampEdgeCoordinate(bottomY, vMin, vMax));
		}
		const topY = rect.top - HUD_EXCLUSION_MARGIN - vHalf;
		if (topY >= vMin) {
			sideYCoords.add(clampEdgeCoordinate(topY, vMin, vMax));
		}
	}

	for (const cy of sideYCoords) {
		fallbackCandidates.push({ x: box.xMax, y: cy, edge: "right" });
		fallbackCandidates.push({ x: box.xMin, y: cy, edge: "left" });
	}
	for (const cx of horizXCoords) {
		fallbackCandidates.push({ x: cx, y: box.yMax, edge: "bottom" });
		fallbackCandidates.push({ x: cx, y: box.yMin, edge: "top" });
	}

	const validFallbacks = fallbackCandidates.filter(
		(candidate) => !overlapsAny(candidate.x, candidate.y, candidate.edge),
	);
	if (validFallbacks.length > 0) {
		validFallbacks.sort((a, b) => {
			const distA = Math.hypot(a.x - initialX, a.y - initialY);
			const distB = Math.hypot(b.x - initialX, b.y - initialY);
			return distA - distB;
		});
		return validFallbacks[0];
	}

	// Fallback if footprint clearance is impossible on an ultra-tiny viewport:
	// guarantee at least the anchor point itself never lands inside any exclusion rect.
	const anchorOnlyFallbacks = fallbackCandidates.filter(
		(candidate) => !overlapsAny(candidate.x, candidate.y, candidate.edge, 0, 0),
	);
	if (anchorOnlyFallbacks.length > 0) {
		anchorOnlyFallbacks.sort((a, b) => {
			const distA = Math.hypot(a.x - initialX, a.y - initialY);
			const distB = Math.hypot(b.x - initialX, b.y - initialY);
			return distA - distB;
		});
		return anchorOnlyFallbacks[0];
	}

	return { x: initialX, y: initialY, edge };
}

export function clampPointToViewportPerimeter(
	point: ViewportPoint,
	size?: Partial<ViewportSize> | null,
	padding?: Partial<EdgeClampPadding>,
	exclusionRects?: readonly HudExclusionRect[],
	footprint?: EdgeFootprintOptions,
): ClampedEdgePoint {
	const box = resolveClampBox(size, padding);
	const ox = (box.xMin + box.xMax) / 2;
	const oy = (box.yMin + box.yMax) / 2;

	if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
		const adjusted = applyExclusionRects(
			ox,
			box.yMin,
			"top",
			box,
			exclusionRects,
			footprint,
		);
		return {
			x: adjusted.x,
			y: adjusted.y,
			edge: adjusted.edge,
			bearingDeg: 0,
		};
	}

	const dx = point.x - ox;
	const dy = point.y - oy;
	if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) {
		const adjusted = applyExclusionRects(
			ox,
			box.yMin,
			"top",
			box,
			exclusionRects,
			footprint,
		);
		return {
			x: adjusted.x,
			y: adjusted.y,
			edge: adjusted.edge,
			bearingDeg: 0,
		};
	}

	const candidates: Array<{ edge: ViewportEdge; t: number }> = [];
	if (dx > 1e-12) {
		candidates.push({ edge: "right", t: (box.xMax - ox) / dx });
	}
	if (dx < -1e-12) {
		candidates.push({ edge: "left", t: (box.xMin - ox) / dx });
	}
	if (dy > 1e-12) {
		candidates.push({ edge: "bottom", t: (box.yMax - oy) / dy });
	}
	if (dy < -1e-12) {
		candidates.push({ edge: "top", t: (box.yMin - oy) / dy });
	}

	const validCandidates = candidates.filter(
		(candidate) => Number.isFinite(candidate.t) && candidate.t > 0,
	);
	if (validCandidates.length === 0) {
		const adjusted = applyExclusionRects(
			ox,
			box.yMin,
			"top",
			box,
			exclusionRects,
			footprint,
		);
		return {
			x: adjusted.x,
			y: adjusted.y,
			edge: adjusted.edge,
			bearingDeg: 0,
		};
	}

	validCandidates.sort((a, b) => {
		if (Math.abs(a.t - b.t) > 1e-9) {
			return a.t - b.t;
		}
		return EDGE_PRIORITY[a.edge] - EDGE_PRIORITY[b.edge];
	});

	const winner = validCandidates[0];
	let clampedX = Math.min(box.xMax, Math.max(box.xMin, ox + winner.t * dx));
	let clampedY = Math.min(box.yMax, Math.max(box.yMin, oy + winner.t * dy));

	switch (winner.edge) {
		case "top":
			clampedY = box.yMin;
			break;
		case "bottom":
			clampedY = box.yMax;
			break;
		case "left":
			clampedX = box.xMin;
			break;
		case "right":
			clampedX = box.xMax;
			break;
	}

	const adjusted = applyExclusionRects(
		clampedX,
		clampedY,
		winner.edge,
		box,
		exclusionRects,
		footprint,
	);

	const rawDeg = (Math.atan2(dx, -dy) * 180) / Math.PI;
	const bearingDeg = ((rawDeg % 360) + 360) % 360;

	return {
		x: adjusted.x,
		y: adjusted.y,
		edge: adjusted.edge,
		bearingDeg: Number.isFinite(bearingDeg) ? bearingDeg : 0,
	};
}

function spreadSortedPositions(
	positions: readonly number[],
	axisMin: number,
	axisMax: number,
	minGap: number,
): number[] {
	if (positions.length <= 1) {
		return positions.map((pos) => Math.min(axisMax, Math.max(axisMin, pos)));
	}
	const span = Math.max(0, axisMax - axisMin);
	const effectiveGap = Math.min(minGap, span / (positions.length - 1));
	const result = positions.map((pos) =>
		Math.min(axisMax, Math.max(axisMin, pos)),
	);

	for (let i = 1; i < result.length; i += 1) {
		if (result[i] < result[i - 1] + effectiveGap) {
			result[i] = Math.min(axisMax, result[i - 1] + effectiveGap);
		}
	}

	for (let i = result.length - 2; i >= 0; i -= 1) {
		if (result[i] > result[i + 1] - effectiveGap) {
			result[i] = Math.max(axisMin, result[i + 1] - effectiveGap);
		}
	}

	for (let i = 1; i < result.length; i += 1) {
		if (result[i] < result[i - 1] + effectiveGap) {
			result[i] = Math.min(axisMax, result[i - 1] + effectiveGap);
		}
	}

	return result;
}

function subtractForbiddenIntervals(
	rangeMin: number,
	rangeMax: number,
	forbidden: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
	if (rangeMax < rangeMin) {
		return [];
	}
	let intervals: Array<[number, number]> = [[rangeMin, rangeMax]];
	for (const [fMin, fMax] of forbidden) {
		if (fMax <= fMin) {
			continue;
		}
		const next: Array<[number, number]> = [];
		for (const [a, b] of intervals) {
			if (fMax <= a || fMin >= b) {
				next.push([a, b]);
			} else {
				if (fMin > a) {
					next.push([a, Math.min(b, fMin)]);
				}
				if (fMax < b) {
					next.push([Math.max(a, fMax), b]);
				}
			}
		}
		intervals = next;
	}
	return intervals;
}

interface ExclusionWithMargin {
	rect: HudExclusionRect;
	margin: number;
}

function buildForbiddenFromExclusions(
	edge: ViewportEdge,
	fixedCoord: number,
	exclusions: readonly ExclusionWithMargin[],
	padH: number,
	padV: number,
): Array<[number, number]> {
	const isHorizontal = edge === "top" || edge === "bottom";
	const forbidden: Array<[number, number]> = [];
	for (const { rect, margin } of exclusions) {
		if (!isValidExclusionRect(rect)) {
			continue;
		}
		if (isHorizontal) {
			const y0 = edge === "top" ? fixedCoord : fixedCoord - padV * 2;
			const y1 = edge === "top" ? fixedCoord + padV * 2 : fixedCoord;
			if (y1 >= rect.top && y0 <= rect.bottom) {
				forbidden.push([
					rect.left - margin - padH,
					rect.right + margin + padH,
				]);
			}
		} else {
			const x0 = edge === "left" ? fixedCoord : fixedCoord - padH * 2;
			const x1 = edge === "left" ? fixedCoord + padH * 2 : fixedCoord;
			if (x1 >= rect.left && x0 <= rect.right) {
				forbidden.push([
					rect.top - margin - padV,
					rect.bottom + margin + padV,
				]);
			}
		}
	}
	return forbidden;
}

function resolveEdgeFreeIntervals(
	edge: ViewportEdge,
	fixedCoord: number,
	baseMin: number,
	baseMax: number,
	exclusionRects: readonly HudExclusionRect[],
	hHalf: number,
	vHalf: number,
): Array<[number, number]> {
	const exclusions: ExclusionWithMargin[] = exclusionRects.map((rect) => ({
		rect,
		margin: HUD_EXCLUSION_MARGIN,
	}));

	const withFootprint = subtractForbiddenIntervals(
		baseMin,
		baseMax,
		buildForbiddenFromExclusions(edge, fixedCoord, exclusions, hHalf, vHalf),
	);
	if (withFootprint.length > 0) {
		return withFootprint;
	}

	return subtractForbiddenIntervals(
		baseMin,
		baseMax,
		buildForbiddenFromExclusions(edge, fixedCoord, exclusions, 0, 0),
	);
}

function computeIntervalCapacity(
	interval: readonly [number, number],
	requiredSpacing: number,
): number {
	const [a, b] = interval;
	if (b < a) {
		return 0;
	}
	if (requiredSpacing <= 0) {
		return Number.POSITIVE_INFINITY;
	}
	return 1 + Math.floor((b - a) / requiredSpacing);
}

function distanceToInterval(
	coord: number,
	interval: readonly [number, number],
): number {
	const [a, b] = interval;
	const clamped = Math.min(b, Math.max(a, coord));
	return Math.abs(coord - clamped);
}

function getFixedCoordForEdge(
	edge: ViewportEdge,
	box: { xMin: number; xMax: number; yMin: number; yMax: number },
): number {
	switch (edge) {
		case "top":
			return box.yMin;
		case "bottom":
			return box.yMax;
		case "left":
			return box.xMin;
		case "right":
			return box.xMax;
	}
}

function getSpillTargetOrder(
	sourceEdge: ViewportEdge,
	itemX: number,
	box: { xMin: number; xMax: number; yMin: number; yMax: number },
): ViewportEdge[] {
	if (sourceEdge === "top" || sourceEdge === "bottom") {
		const midX = (box.xMin + box.xMax) / 2;
		const verticalOrder: ViewportEdge[] =
			itemX < midX ? ["left", "right"] : ["right", "left"];
		return [...verticalOrder, sourceEdge === "top" ? "bottom" : "top"];
	}
	const oppositeVertical: ViewportEdge =
		sourceEdge === "right" ? "left" : "right";
	return [oppositeVertical, "bottom", "top"];
}

export function deoverlapEdgeIndicators<T extends ClampedEdgePoint>(
	items: readonly T[],
	size?: Partial<ViewportSize> | null,
	padding?: Partial<EdgeClampPadding>,
	minGapOrOptions?: number | DeoverlapOptions,
	exclusionRectsArg?: readonly HudExclusionRect[],
): T[] {
	if (items.length === 0) {
		return [];
	}

	const optionsObj: DeoverlapOptions =
		typeof minGapOrOptions === "object" && minGapOrOptions !== null
			? minGapOrOptions
			: {};
	const explicitScalarGap =
		typeof minGapOrOptions === "number" &&
		Number.isFinite(minGapOrOptions) &&
		minGapOrOptions >= 0
			? minGapOrOptions
			: undefined;

	const fallbackGap =
		explicitScalarGap ??
		(typeof optionsObj.minGap === "number" &&
		Number.isFinite(optionsObj.minGap) &&
		optionsObj.minGap >= 0
			? optionsObj.minGap
			: undefined);

	const horizontalMinGap =
		typeof optionsObj.horizontalMinGap === "number" &&
		Number.isFinite(optionsObj.horizontalMinGap) &&
		optionsObj.horizontalMinGap >= 0
			? optionsObj.horizontalMinGap
			: (fallbackGap ?? DEFAULT_HORIZONTAL_EDGE_MIN_GAP);

	const verticalMinGap =
		typeof optionsObj.verticalMinGap === "number" &&
		Number.isFinite(optionsObj.verticalMinGap) &&
		optionsObj.verticalMinGap >= 0
			? optionsObj.verticalMinGap
			: (fallbackGap ?? DEFAULT_VERTICAL_EDGE_MIN_GAP);

	const horizontalHalfWidth =
		optionsObj.horizontalHalfWidth !== undefined
			? sanitizeFootprintValue(optionsObj.horizontalHalfWidth)
			: explicitScalarGap !== undefined
				? 0
				: DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH;

	const verticalHalfHeight =
		optionsObj.verticalHalfHeight !== undefined
			? sanitizeFootprintValue(optionsObj.verticalHalfHeight)
			: explicitScalarGap !== undefined
				? 0
				: DEFAULT_VERTICAL_EDGE_HALF_HEIGHT;

	const exclusionRects =
		optionsObj.exclusionRects ?? exclusionRectsArg ?? [];

	const box = resolveClampBox(size, padding);
	const { hMin, hMax } = resolveHorizontalBounds(box, horizontalHalfWidth);
	const { vMin, vMax } = resolveVerticalBounds(box, verticalHalfHeight);

	const indexed = items.map((item, originalIndex) => ({
		item,
		originalIndex,
	}));
	const output = new Array<T>(items.length);
	const hasFootprint = horizontalHalfWidth > 0 || verticalHalfHeight > 0;

	if (!hasFootprint) {
		const legacyEdges: readonly ViewportEdge[] = [
			"top",
			"right",
			"bottom",
			"left",
		];
		for (const edge of legacyEdges) {
			const group = indexed.filter((entry) => entry.item.edge === edge);
			if (group.length === 0) {
				continue;
			}
			const isHorizontal = edge === "top" || edge === "bottom";
			group.sort((a, b) =>
				isHorizontal ? a.item.x - b.item.x : a.item.y - b.item.y,
			);

			const edgeMinGap = isHorizontal ? horizontalMinGap : verticalMinGap;
			const fixedCoord = getFixedCoordForEdge(edge, box);
			const fullMin = isHorizontal ? box.xMin : box.yMin;
			const fullMax = isHorizontal ? box.xMax : box.yMax;
			const insetMin = isHorizontal ? hMin : vMin;
			const insetMax = isHorizontal ? hMax : vMax;

			let freeIntervals = resolveEdgeFreeIntervals(
				edge,
				fixedCoord,
				insetMin,
				insetMax,
				exclusionRects,
				0,
				0,
			);
			if (freeIntervals.length === 0) {
				freeIntervals = [[fullMin, fullMax]];
			}

			const buckets = freeIntervals.map(() => [] as typeof group);
			for (const entry of group) {
				const coord = isHorizontal ? entry.item.x : entry.item.y;
				let bestIdx = 0;
				let bestDist = Number.POSITIVE_INFINITY;
				for (let idx = 0; idx < freeIntervals.length; idx += 1) {
					const dist = distanceToInterval(coord, freeIntervals[idx]);
					if (dist < bestDist) {
						bestDist = dist;
						bestIdx = idx;
					}
				}
				buckets[bestIdx].push(entry);
			}

			buckets.forEach((bucket, bucketIdx) => {
				if (bucket.length === 0) {
					return;
				}
				const [intervalMin, intervalMax] = freeIntervals[bucketIdx];
				const rawCoords = bucket.map((entry) =>
					isHorizontal ? entry.item.x : entry.item.y,
				);
				const spreadCoords = spreadSortedPositions(
					rawCoords,
					intervalMin,
					intervalMax,
					edgeMinGap,
				);
				bucket.forEach((entry, itemIdx) => {
					const coord = spreadCoords[itemIdx];
					output[entry.originalIndex] = {
						...entry.item,
						x: isHorizontal ? coord : entry.item.x,
						y: isHorizontal ? entry.item.y : coord,
					};
				});
			});
		}

		return output;
	}

	const hudExclusions: ExclusionWithMargin[] = exclusionRects.map((rect) => ({
		rect,
		margin: HUD_EXCLUSION_MARGIN,
	}));
	const edgeOrder: readonly ViewportEdge[] = ["top", "bottom", "right", "left"];

	const getInsetRange = (edge: ViewportEdge): [number, number] =>
		edge === "top" || edge === "bottom" ? [hMin, hMax] : [vMin, vMax];

	const getFootprintSpacing = (edge: ViewportEdge): number =>
		edge === "top" || edge === "bottom"
			? horizontalHalfWidth * 2
			: verticalHalfHeight * 2;

	const getEdgeIntervals = (
		edge: ViewportEdge,
		indicatorMargin: number,
		footprints: readonly HudExclusionRect[],
	): Array<[number, number]> => {
		const [insetMin, insetMax] = getInsetRange(edge);
		const fixedCoord = getFixedCoordForEdge(edge, box);
		const exclusions: ExclusionWithMargin[] =
			footprints.length > 0
				? [
						...hudExclusions,
						...footprints.map((rect) => ({
							rect,
							margin: indicatorMargin,
						})),
					]
				: hudExclusions;
		return subtractForbiddenIntervals(
			insetMin,
			insetMax,
			buildForbiddenFromExclusions(
				edge,
				fixedCoord,
				exclusions,
				horizontalHalfWidth,
				verticalHalfHeight,
			),
		);
	};

	const hudIntervalsByEdge = new Map<ViewportEdge, Array<[number, number]>>();
	const hudCapByEdge = new Map<ViewportEdge, number>();
	for (const edge of edgeOrder) {
		const intervals = getEdgeIntervals(edge, 0, []);
		hudIntervalsByEdge.set(edge, intervals);
		const spacing = getFootprintSpacing(edge);
		const capacity = intervals.reduce(
			(sum, iv) => sum + computeIntervalCapacity(iv, spacing),
			0,
		);
		hudCapByEdge.set(edge, capacity);
	}

	type IndexedEntry = (typeof indexed)[number];
	type PlacedEntry = {
		entry: IndexedEntry;
		edge: ViewportEdge;
		x: number;
		y: number;
	};
	type LayoutResult = {
		placements: PlacedEntry[];
		placedFootprints: HudExclusionRect[];
		rejected: IndexedEntry[];
	};

	const selectEntriesForCapacity = (
		group: readonly IndexedEntry[],
		edge: ViewportEdge,
		intervals: ReadonlyArray<readonly [number, number]>,
		capacity: number,
	): { kept: IndexedEntry[]; overflow: IndexedEntry[] } => {
		if (capacity <= 0) {
			return { kept: [], overflow: [...group] };
		}
		if (capacity >= group.length) {
			return { kept: [...group], overflow: [] };
		}
		const isHorizontal = edge === "top" || edge === "bottom";
		const scored = group.map((entry) => {
			const coord = isHorizontal ? entry.item.x : entry.item.y;
			let bestDist = Number.POSITIVE_INFINITY;
			let bestMidDist = Number.POSITIVE_INFINITY;
			for (const iv of intervals) {
				const dist = distanceToInterval(coord, iv);
				const midDist = Math.abs(coord - (iv[0] + iv[1]) / 2);
				if (
					dist < bestDist - 1e-6 ||
					(Math.abs(dist - bestDist) <= 1e-6 && midDist < bestMidDist)
				) {
					bestDist = dist;
					bestMidDist = midDist;
				}
			}
			return { entry, bestDist, bestMidDist };
		});
		scored.sort(
			(a, b) =>
				a.bestDist - b.bestDist ||
				a.bestMidDist - b.bestMidDist ||
				a.entry.originalIndex - b.entry.originalIndex,
		);
		return {
			kept: scored.slice(0, capacity).map((s) => s.entry),
			overflow: scored.slice(capacity).map((s) => s.entry),
		};
	};

	const layoutEdges = (
		candidateBuckets: ReadonlyMap<ViewportEdge, readonly IndexedEntry[]>,
	): LayoutResult => {
		const nonEmptyEdges = edgeOrder.filter(
			(edge) => (candidateBuckets.get(edge)?.length ?? 0) > 0,
		);

		const runOrder = (orderedEdges: readonly ViewportEdge[]): LayoutResult => {
			const placedFootprints: HudExclusionRect[] = [];
			const placements: PlacedEntry[] = [];
			const rejected: IndexedEntry[] = [];

			for (const edge of orderedEdges) {
				const group = candidateBuckets.get(edge) ?? [];
				const isHorizontal = edge === "top" || edge === "bottom";
				const edgeMinGap = isHorizontal ? horizontalMinGap : verticalMinGap;
				const fixedCoord = getFixedCoordForEdge(edge, box);
				const footprintSpacing = getFootprintSpacing(edge);
				const spreadGap = Math.max(edgeMinGap, footprintSpacing);

				let freeIntervals = getEdgeIntervals(
					edge,
					INDICATOR_FOOTPRINT_GAP,
					placedFootprints,
				);
				let totalCap = freeIntervals.reduce(
					(sum, iv) => sum + computeIntervalCapacity(iv, footprintSpacing),
					0,
				);
				for (const margin of [INDICATOR_FOOTPRINT_GAP_TIGHT, 0]) {
					if (totalCap >= group.length) {
						break;
					}
					const tighterIntervals = getEdgeIntervals(
						edge,
						margin,
						placedFootprints,
					);
					const tighterCap = tighterIntervals.reduce(
						(sum, iv) => sum + computeIntervalCapacity(iv, footprintSpacing),
						0,
					);
					if (tighterCap > totalCap) {
						freeIntervals = tighterIntervals;
						totalCap = tighterCap;
					}
				}

				const { kept, overflow } = selectEntriesForCapacity(
					group,
					edge,
					freeIntervals,
					totalCap,
				);
				rejected.push(...overflow);

				if (kept.length === 0 || freeIntervals.length === 0) {
					continue;
				}

				const sortedKept = [...kept].sort((a, b) =>
					isHorizontal ? a.item.x - b.item.x : a.item.y - b.item.y,
				);
				const caps = freeIntervals.map((iv) =>
					computeIntervalCapacity(iv, footprintSpacing),
				);
				const buckets = freeIntervals.map(() => [] as IndexedEntry[]);
				for (const entry of sortedKept) {
					const coord = isHorizontal ? entry.item.x : entry.item.y;
					let bestIdx = -1;
					let bestDist = Number.POSITIVE_INFINITY;
					for (let idx = 0; idx < freeIntervals.length; idx += 1) {
						if (buckets[idx].length >= caps[idx]) {
							continue;
						}
						const dist = distanceToInterval(coord, freeIntervals[idx]);
						if (dist < bestDist) {
							bestDist = dist;
							bestIdx = idx;
						}
					}
					if (bestIdx !== -1) {
						buckets[bestIdx].push(entry);
					}
				}

				buckets.forEach((bucket, bucketIdx) => {
					if (bucket.length === 0) {
						return;
					}
					bucket.sort((a, b) =>
						isHorizontal ? a.item.x - b.item.x : a.item.y - b.item.y,
					);
					const [intervalMin, intervalMax] = freeIntervals[bucketIdx];
					const rawCoords = bucket.map((entry) =>
						isHorizontal ? entry.item.x : entry.item.y,
					);
					const spreadCoords = spreadSortedPositions(
						rawCoords,
						intervalMin,
						intervalMax,
						spreadGap,
					);
					bucket.forEach((entry, itemIdx) => {
						const coord = spreadCoords[itemIdx];
						const x = isHorizontal ? coord : fixedCoord;
						const y = isHorizontal ? fixedCoord : coord;
						placements.push({ entry, edge, x, y });
						placedFootprints.push(
							getIndicatorFootprint(
								x,
								y,
								edge,
								horizontalHalfWidth,
								verticalHalfHeight,
							),
						);
					});
				});
			}

			return { placements, placedFootprints, rejected };
		};

		const slackOrder = [...nonEmptyEdges].sort((a, b) => {
			const capA = hudCapByEdge.get(a) ?? 0;
			const capB = hudCapByEdge.get(b) ?? 0;
			const lenA = candidateBuckets.get(a)?.length ?? 0;
			const lenB = candidateBuckets.get(b)?.length ?? 0;
			const slackA = capA - lenA;
			const slackB = capB - lenB;
			if (slackA !== slackB) {
				return slackA - slackB;
			}
			if (capA !== capB) {
				return capA - capB;
			}
			return EDGE_PRIORITY[a] - EDGE_PRIORITY[b];
		});

		const primaryResult = runOrder(slackOrder);
		if (primaryResult.rejected.length === 0 || nonEmptyEdges.length <= 1) {
			return primaryResult;
		}

		const fewestFirstOrder = [...nonEmptyEdges].sort((a, b) => {
			const lenA = candidateBuckets.get(a)?.length ?? 0;
			const lenB = candidateBuckets.get(b)?.length ?? 0;
			if (lenA !== lenB) {
				return lenA - lenB;
			}
			const capA = hudCapByEdge.get(a) ?? 0;
			const capB = hudCapByEdge.get(b) ?? 0;
			if (capA !== capB) {
				return capA - capB;
			}
			return EDGE_PRIORITY[a] - EDGE_PRIORITY[b];
		});

		const alternateResult = runOrder(fewestFirstOrder);
		return alternateResult.rejected.length < primaryResult.rejected.length
			? alternateResult
			: primaryResult;
	};

	const cloneBuckets = (
		source: ReadonlyMap<ViewportEdge, readonly IndexedEntry[]>,
	): Map<ViewportEdge, IndexedEntry[]> =>
		new Map(edgeOrder.map((edge) => [edge, [...(source.get(edge) ?? [])]]));

	const initialBuckets = new Map<ViewportEdge, IndexedEntry[]>(
		edgeOrder.map((edge) => [edge, []]),
	);
	const spillQueue: IndexedEntry[] = [];

	for (const edge of edgeOrder) {
		const rawGroup = indexed.filter((entry) => entry.item.edge === edge);
		if (rawGroup.length === 0) {
			continue;
		}
		const hudIntervals = hudIntervalsByEdge.get(edge) ?? [];
		const hudCap = hudCapByEdge.get(edge) ?? 0;
		const { kept, overflow } = selectEntriesForCapacity(
			rawGroup,
			edge,
			hudIntervals,
			hudCap,
		);
		initialBuckets.set(edge, kept);
		spillQueue.push(...overflow);
	}

	let activeLayout = layoutEdges(initialBuckets);
	const activeBuckets = new Map<ViewportEdge, IndexedEntry[]>(
		edgeOrder.map((edge) => [edge, []]),
	);
	for (const placement of activeLayout.placements) {
		activeBuckets.get(placement.edge)?.push(placement.entry);
	}
	spillQueue.push(...activeLayout.rejected);

	const unplacedOverflow: IndexedEntry[] = [];

	for (const entry of spillQueue) {
		const targetOrder = getSpillTargetOrder(
			entry.item.edge,
			entry.item.x,
			box,
		);
		let placed = false;

		for (const targetEdge of targetOrder) {
			if ((hudCapByEdge.get(targetEdge) ?? 0) <= 0) {
				continue;
			}
			const targetFixed = getFixedCoordForEdge(targetEdge, box);
			const targetIsHoriz =
				targetEdge === "top" || targetEdge === "bottom";
			const suggestedX = targetIsHoriz
				? clampEdgeCoordinate(entry.item.x, hMin, hMax)
				: targetFixed;
			const suggestedY = targetIsHoriz
				? targetFixed
				: entry.item.edge === "top"
					? vMin
					: entry.item.edge === "bottom"
						? vMax
						: clampEdgeCoordinate(entry.item.y, vMin, vMax);

			const trialBuckets = cloneBuckets(activeBuckets);
			trialBuckets.get(targetEdge)?.push({
				originalIndex: entry.originalIndex,
				item: {
					...entry.item,
					edge: targetEdge,
					x: suggestedX,
					y: suggestedY,
				},
			});

			const trialLayout = layoutEdges(trialBuckets);
			if (trialLayout.rejected.length === 0) {
				activeBuckets.clear();
				for (const edge of edgeOrder) {
					activeBuckets.set(edge, trialBuckets.get(edge) ?? []);
				}
				activeLayout = trialLayout;
				placed = true;
				break;
			}
		}

		if (!placed) {
			unplacedOverflow.push(entry);
		}
	}

	for (const placement of activeLayout.placements) {
		output[placement.entry.originalIndex] = {
			...placement.entry.item,
			edge: placement.edge,
			x: placement.x,
			y: placement.y,
		};
	}

	if (unplacedOverflow.length > 0) {
		const hudClearEdges = edgeOrder.filter(
			(edge) => (hudIntervalsByEdge.get(edge)?.length ?? 0) > 0,
		);
		const placedCountByEdge = new Map<ViewportEdge, number>(
			edgeOrder.map((edge) => [edge, activeBuckets.get(edge)?.length ?? 0]),
		);
		const overflowFootprints = [...activeLayout.placedFootprints];
		const overflowByEdge = new Map<ViewportEdge, IndexedEntry[]>(
			edgeOrder.map((edge) => [edge, []]),
		);

		for (const entry of unplacedOverflow) {
			if (hudClearEdges.length === 0) {
				overflowByEdge.get(entry.item.edge)?.push(entry);
				continue;
			}

			let bestEdge = hudClearEdges[0];
			let bestHasFree = false;
			let bestCrowding = Number.POSITIVE_INFINITY;
			let bestDist = Number.POSITIVE_INFINITY;

			for (const candidateEdge of hudClearEdges) {
				const candidateIsHoriz =
					candidateEdge === "top" || candidateEdge === "bottom";
				const candidateFixed = getFixedCoordForEdge(candidateEdge, box);
				const candidateCoord = candidateIsHoriz
					? clampEdgeCoordinate(entry.item.x, hMin, hMax)
					: entry.item.edge === "top"
						? vMin
						: entry.item.edge === "bottom"
							? vMax
							: clampEdgeCoordinate(entry.item.y, vMin, vMax);
				const spareIntervals = getEdgeIntervals(
					candidateEdge,
					0,
					overflowFootprints,
				);
				const hasFree = spareIntervals.some(([a, b]) => b >= a);
				const crowding =
					((placedCountByEdge.get(candidateEdge) ?? 0) + 1) /
					Math.max(1, hudCapByEdge.get(candidateEdge) ?? 1);
				const hudIntervals = hudIntervalsByEdge.get(candidateEdge) ?? [];
				let dist = Number.POSITIVE_INFINITY;
				for (const iv of hudIntervals) {
					const d = distanceToInterval(candidateCoord, iv);
					if (d < dist) {
						dist = d;
					}
				}
				const totalDist =
					dist +
					Math.abs(
						(candidateIsHoriz ? entry.item.y : entry.item.x) - candidateFixed,
					) *
						0.001;

				const betterFree = hasFree && !bestHasFree;
				const sameFree = hasFree === bestHasFree;
				if (
					betterFree ||
					(sameFree &&
						(crowding < bestCrowding - 1e-6 ||
							(Math.abs(crowding - bestCrowding) <= 1e-6 &&
								(totalDist < bestDist - 1e-6 ||
									(Math.abs(totalDist - bestDist) <= 1e-6 &&
										EDGE_PRIORITY[candidateEdge] <
											EDGE_PRIORITY[bestEdge])))))
				) {
					bestEdge = candidateEdge;
					bestHasFree = hasFree;
					bestCrowding = crowding;
					bestDist = totalDist;
				}
			}

			placedCountByEdge.set(
				bestEdge,
				(placedCountByEdge.get(bestEdge) ?? 0) + 1,
			);
			const bestIsHoriz = bestEdge === "top" || bestEdge === "bottom";
			const bestFixed = getFixedCoordForEdge(bestEdge, box);
			overflowByEdge.get(bestEdge)?.push({
				originalIndex: entry.originalIndex,
				item: {
					...entry.item,
					edge: bestEdge,
					x: bestIsHoriz
						? clampEdgeCoordinate(entry.item.x, hMin, hMax)
						: bestFixed,
					y: bestIsHoriz
						? bestFixed
						: entry.item.edge === "top"
							? vMin
							: entry.item.edge === "bottom"
								? vMax
								: clampEdgeCoordinate(entry.item.y, vMin, vMax),
				},
			});
		}

		for (const edge of edgeOrder) {
			const group = overflowByEdge.get(edge) ?? [];
			if (group.length === 0) {
				continue;
			}
			const isHorizontal = edge === "top" || edge === "bottom";
			const edgeMinGap = isHorizontal ? horizontalMinGap : verticalMinGap;
			const fixedCoord = getFixedCoordForEdge(edge, box);
			const [insetMin, insetMax] = getInsetRange(edge);
			const fullMin = isHorizontal ? box.xMin : box.yMin;
			const fullMax = isHorizontal ? box.xMax : box.yMax;

			let freeIntervals = getEdgeIntervals(edge, 0, overflowFootprints);
			if (freeIntervals.length === 0) {
				freeIntervals = hudIntervalsByEdge.get(edge) ?? [];
			}
			if (freeIntervals.length === 0) {
				freeIntervals = resolveEdgeFreeIntervals(
					edge,
					fixedCoord,
					fullMin,
					fullMax,
					exclusionRects,
					0,
					0,
				);
			}
			if (freeIntervals.length === 0) {
				freeIntervals = [[insetMin, insetMax]];
			}

			group.sort((a, b) =>
				isHorizontal ? a.item.x - b.item.x : a.item.y - b.item.y,
			);
			const buckets = freeIntervals.map(() => [] as IndexedEntry[]);
			for (const entry of group) {
				const coord = isHorizontal ? entry.item.x : entry.item.y;
				let bestIdx = 0;
				let bestDist = Number.POSITIVE_INFINITY;
				for (let idx = 0; idx < freeIntervals.length; idx += 1) {
					const dist = distanceToInterval(coord, freeIntervals[idx]);
					if (dist < bestDist) {
						bestDist = dist;
						bestIdx = idx;
					}
				}
				buckets[bestIdx].push(entry);
			}

			buckets.forEach((bucket, bucketIdx) => {
				if (bucket.length === 0) {
					return;
				}
				const [intervalMin, intervalMax] = freeIntervals[bucketIdx];
				const rawCoords = bucket.map((entry) =>
					isHorizontal ? entry.item.x : entry.item.y,
				);
				const spreadCoords = spreadSortedPositions(
					rawCoords,
					intervalMin,
					intervalMax,
					edgeMinGap,
				);
				bucket.forEach((entry, itemIdx) => {
					const coord = spreadCoords[itemIdx];
					const x = isHorizontal ? coord : fixedCoord;
					const y = isHorizontal ? fixedCoord : coord;
					output[entry.originalIndex] = {
						...entry.item,
						edge,
						x,
						y,
					};
					overflowFootprints.push(
						getIndicatorFootprint(
							x,
							y,
							edge,
							horizontalHalfWidth,
							verticalHalfHeight,
						),
					);
				});
			});
		}
	}

	return output;
}

export function partitionStationsByViewport<T extends StationCoordinateLike>(
	stations: readonly T[],
	viewport: HydrometryViewportSnapshot,
	options?: {
		padding?: Partial<EdgeClampPadding>;
		exclusionRects?: readonly HudExclusionRect[];
		minGap?: number;
		horizontalMinGap?: number;
		verticalMinGap?: number;
		horizontalHalfWidth?: number;
		verticalHalfHeight?: number;
	},
): PartitionedStationsResult<T> {
	const effectiveSize = sanitizeViewportSize(viewport.containerSize);
	const safeCenter = sanitizeCenter(viewport.center, CLORINDA_CENTER);
	const safeZoom =
		typeof viewport.zoom === "number" && Number.isFinite(viewport.zoom)
			? viewport.zoom
			: CLORINDA_DEFAULT_ZOOM;
	const safeBearing =
		typeof viewport.bearing === "number" && Number.isFinite(viewport.bearing)
			? viewport.bearing
			: 0;
	const effectiveBounds = isValidViewportBounds(viewport.bounds)
		? viewport.bounds
		: computeMercatorViewportBounds(
				safeCenter,
				safeZoom,
				safeBearing,
				effectiveSize,
			);

	const horizontalHalfWidth =
		options?.horizontalHalfWidth !== undefined
			? sanitizeFootprintValue(options.horizontalHalfWidth)
			: DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH;
	const verticalHalfHeight =
		options?.verticalHalfHeight !== undefined
			? sanitizeFootprintValue(options.verticalHalfHeight)
			: DEFAULT_VERTICAL_EDGE_HALF_HEIGHT;
	const horizontalMinGap =
		options?.horizontalMinGap ??
		options?.minGap ??
		DEFAULT_HORIZONTAL_EDGE_MIN_GAP;
	const verticalMinGap =
		options?.verticalMinGap ??
		options?.minGap ??
		DEFAULT_VERTICAL_EDGE_MIN_GAP;

	const inBounds: InBoundsStationPoint<T>[] = [];
	const rawOutOfBounds: OutOfBoundsStationIndicator<T>[] = [];
	const isRotated = Math.abs(safeBearing % 360) > 0.01;

	for (const station of stations) {
		const projected = projectLngLatToViewport(
			station.coordinates,
			safeCenter,
			safeZoom,
			safeBearing,
			effectiveSize,
		);
		const insideBounds = isPointInViewportBounds(
			station.coordinates,
			effectiveBounds,
		);
		const insideRotatedFrame =
			!isRotated ||
			(projected.x >= 0 &&
				projected.x <= effectiveSize.width &&
				projected.y >= 0 &&
				projected.y <= effectiveSize.height);

		if (
			insideBounds &&
			insideRotatedFrame &&
			Number.isFinite(projected.x) &&
			Number.isFinite(projected.y)
		) {
			inBounds.push({
				station,
				x: projected.x,
				y: projected.y,
			});
		} else {
			const clamped = clampPointToViewportPerimeter(
				projected,
				effectiveSize,
				options?.padding,
				options?.exclusionRects,
				{
					horizontalHalfWidth,
					verticalHalfHeight,
				},
			);
			rawOutOfBounds.push({
				station,
				...clamped,
			});
		}
	}

	const outOfBounds = deoverlapEdgeIndicators(
		rawOutOfBounds,
		effectiveSize,
		options?.padding,
		{
			minGap: options?.minGap,
			horizontalMinGap,
			verticalMinGap,
			horizontalHalfWidth,
			verticalHalfHeight,
			exclusionRects: options?.exclusionRects,
		},
	);

	return {
		inBounds,
		outOfBounds,
		effectiveSize,
		effectiveBounds,
	};
}
