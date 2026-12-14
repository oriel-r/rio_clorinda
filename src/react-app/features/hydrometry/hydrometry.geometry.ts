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

// Clears top-right theme toggle (56px), bottom-right MapControls (66px wide), and bottom-left AttributionControl (~40px tall).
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
): HudExclusionRect {
	const { width, height } = sanitizeViewportSize(size);
	const left = 12;
	const top = 12;
	const panelWidth =
		width >= 640 ? 320 : Math.max(160, Math.min(336, width - 84));
	const maxExpandedHeight = Math.max(120, height - 128);
	const panelHeight = expanded ? Math.min(356, maxExpandedHeight) : 68;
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
	const initialX =
		edge === "top" || edge === "bottom"
			? clampEdgeCoordinate(x, hMin, hMax)
			: clampEdgeCoordinate(x, box.xMin, box.xMax);
	const initialY = clampEdgeCoordinate(y, box.yMin, box.yMax);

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
			if (bottomY <= box.yMax) {
				sameEdgeCandidates.push({
					x: initialX,
					y: clampEdgeCoordinate(bottomY, box.yMin, box.yMax),
					edge,
				});
			}
			const topY = rect.top - HUD_EXCLUSION_MARGIN - vHalf;
			if (topY >= box.yMin) {
				sameEdgeCandidates.push({
					x: initialX,
					y: clampEdgeCoordinate(topY, box.yMin, box.yMax),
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
	const sideYCoords = new Set<number>([initialY, box.yMin, box.yMax]);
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
		if (bottomY <= box.yMax) {
			sideYCoords.add(clampEdgeCoordinate(bottomY, box.yMin, box.yMax));
		}
		const topY = rect.top - HUD_EXCLUSION_MARGIN - vHalf;
		if (topY >= box.yMin) {
			sideYCoords.add(clampEdgeCoordinate(topY, box.yMin, box.yMax));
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

function resolveEdgeFreeIntervals(
	edge: ViewportEdge,
	fixedCoord: number,
	baseMin: number,
	baseMax: number,
	exclusionRects: readonly HudExclusionRect[],
	hHalf: number,
	vHalf: number,
): Array<[number, number]> {
	const isHorizontal = edge === "top" || edge === "bottom";
	const buildForbidden = (padH: number, padV: number) => {
		const forbidden: Array<[number, number]> = [];
		for (const rect of exclusionRects) {
			if (!isValidExclusionRect(rect)) {
				continue;
			}
			if (isHorizontal) {
				const y0 = edge === "top" ? fixedCoord : fixedCoord - padV * 2;
				const y1 = edge === "top" ? fixedCoord + padV * 2 : fixedCoord;
				if (y1 >= rect.top && y0 <= rect.bottom) {
					forbidden.push([
						rect.left - HUD_EXCLUSION_MARGIN - padH,
						rect.right + HUD_EXCLUSION_MARGIN + padH,
					]);
				}
			} else {
				const x0 = edge === "left" ? fixedCoord : fixedCoord - padH * 2;
				const x1 = edge === "left" ? fixedCoord + padH * 2 : fixedCoord;
				if (x1 >= rect.left && x0 <= rect.right) {
					forbidden.push([
						rect.top - HUD_EXCLUSION_MARGIN - padV,
						rect.bottom + HUD_EXCLUSION_MARGIN + padV,
					]);
				}
			}
		}
		return forbidden;
	};

	const withFootprint = subtractForbiddenIntervals(
		baseMin,
		baseMax,
		buildForbidden(hHalf, vHalf),
	);
	if (withFootprint.length > 0) {
		return withFootprint;
	}

	const anchorOnly = subtractForbiddenIntervals(
		baseMin,
		baseMax,
		buildForbidden(0, 0),
	);
	return anchorOnly;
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

	const indexed = items.map((item, originalIndex) => ({
		item,
		originalIndex,
	}));
	const output = new Array<T>(items.length);

	const edges: readonly ViewportEdge[] = ["top", "right", "bottom", "left"];
	for (const edge of edges) {
		const group = indexed.filter((entry) => entry.item.edge === edge);
		if (group.length === 0) {
			continue;
		}
		const isHorizontal = edge === "top" || edge === "bottom";
		group.sort((a, b) =>
			isHorizontal ? a.item.x - b.item.x : a.item.y - b.item.y,
		);

		const edgeMinGap = isHorizontal ? horizontalMinGap : verticalMinGap;
		const fixedCoord =
			edge === "top"
				? box.yMin
				: edge === "bottom"
					? box.yMax
					: edge === "left"
						? box.xMin
						: box.xMax;
		const fullMin = isHorizontal ? box.xMin : box.yMin;
		const fullMax = isHorizontal ? box.xMax : box.yMax;
		const insetMin = isHorizontal ? hMin : box.yMin;
		const insetMax = isHorizontal ? hMax : box.yMax;

		let freeIntervals = resolveEdgeFreeIntervals(
			edge,
			fixedCoord,
			insetMin,
			insetMax,
			exclusionRects,
			horizontalHalfWidth,
			verticalHalfHeight,
		);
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

		const buckets = freeIntervals.map(() => [] as typeof group);
		for (const entry of group) {
			const coord = isHorizontal ? entry.item.x : entry.item.y;
			let bestIdx = 0;
			let bestDist = Number.POSITIVE_INFINITY;
			for (let idx = 0; idx < freeIntervals.length; idx += 1) {
				const [a, b] = freeIntervals[idx];
				const clamped = Math.min(b, Math.max(a, coord));
				const dist = Math.abs(coord - clamped);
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
