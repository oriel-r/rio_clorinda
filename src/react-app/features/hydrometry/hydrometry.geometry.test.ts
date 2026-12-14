import { describe, expect, it } from "vitest";
import {
	clampPointToViewportPerimeter,
	computeMercatorViewportBounds,
	DEFAULT_EDGE_CLAMP_PADDING,
	DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
	DEFAULT_HORIZONTAL_EDGE_MIN_GAP,
	DEFAULT_VIEWPORT_SIZE,
	deoverlapEdgeIndicators,
	type HudExclusionRect,
	isPointInViewportBounds,
	partitionStationsByViewport,
	projectLngLatToViewport,
	resolveClampBox,
	resolveDefaultTopLeftHudExclusion,
} from "@/features/hydrometry/hydrometry.geometry";
import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
} from "@/features/map/map.config";
import { STATION_CATALOG } from "../../../shared/api";

describe("hydrometry.geometry", () => {
	describe("isPointInViewportBounds", () => {
		const bounds = [-57.8, -25.4, -57.5, -25.15] as const;

		it("returns true for interior and exact boundary coordinates", () => {
			expect(isPointInViewportBounds([-57.7185, -25.2848], bounds)).toBe(true);
			expect(isPointInViewportBounds([-57.8, -25.4], bounds)).toBe(true);
			expect(isPointInViewportBounds([-57.5, -25.15], bounds)).toBe(true);
		});

		it("returns false for coordinates outside any side or with invalid inputs", () => {
			expect(isPointInViewportBounds([-57.81, -25.28], bounds)).toBe(false);
			expect(isPointInViewportBounds([-57.49, -25.28], bounds)).toBe(false);
			expect(isPointInViewportBounds([-57.7, -25.41], bounds)).toBe(false);
			expect(isPointInViewportBounds([-57.7, -25.14], bounds)).toBe(false);
			expect(isPointInViewportBounds([Number.NaN, -25.28], bounds)).toBe(false);
			expect(
				isPointInViewportBounds([-57.7, -25.28], [-57.8, -25.1, -57.5, -25.4]),
			).toBe(false);
		});

		it("handles antimeridian wraparound bounds where west > east", () => {
			const wrapBounds = [170, -20, -170, 20] as const;
			expect(isPointInViewportBounds([175, 0], wrapBounds)).toBe(true);
			expect(isPointInViewportBounds([-175, 0], wrapBounds)).toBe(true);
			expect(isPointInViewportBounds([0, 0], wrapBounds)).toBe(false);
		});
	});

	describe("Web Mercator projection and inverse bounds", () => {
		it("projects center to viewport midpoint and round-trips bounds corners", () => {
			const size = { width: 1024, height: 768 };
			const centerPoint = projectLngLatToViewport(
				CLORINDA_CENTER,
				CLORINDA_CENTER,
				CLORINDA_DEFAULT_ZOOM,
				0,
				size,
			);
			expect(centerPoint.x).toBeCloseTo(512, 4);
			expect(centerPoint.y).toBeCloseTo(384, 4);

			const [west, south, east, north] = computeMercatorViewportBounds(
				CLORINDA_CENTER,
				CLORINDA_DEFAULT_ZOOM,
				0,
				size,
			);
			expect(west).toBeLessThan(east);
			expect(south).toBeLessThan(north);

			const topLeft = projectLngLatToViewport(
				[west, north],
				CLORINDA_CENTER,
				CLORINDA_DEFAULT_ZOOM,
				0,
				size,
			);
			const bottomRight = projectLngLatToViewport(
				[east, south],
				CLORINDA_CENTER,
				CLORINDA_DEFAULT_ZOOM,
				0,
				size,
			);
			expect(topLeft.x).toBeCloseTo(0, 2);
			expect(topLeft.y).toBeCloseTo(0, 2);
			expect(bottomRight.x).toBeCloseTo(1024, 2);
			expect(bottomRight.y).toBeCloseTo(768, 2);
		});

		it("never emits NaN or Infinity for zero-size containers or non-finite inputs", () => {
			const point = projectLngLatToViewport(
				[Number.NaN, Number.POSITIVE_INFINITY],
				[Number.NaN, Number.NEGATIVE_INFINITY],
				Number.NaN,
				Number.POSITIVE_INFINITY,
				{ width: 0, height: 0 },
			);
			expect(Number.isFinite(point.x)).toBe(true);
			expect(Number.isFinite(point.y)).toBe(true);
			expect(point.x).toBeCloseTo(DEFAULT_VIEWPORT_SIZE.width / 2, 4);
			expect(point.y).toBeCloseTo(DEFAULT_VIEWPORT_SIZE.height / 2, 4);

			const bounds = computeMercatorViewportBounds(
				[Number.NaN, Number.NaN],
				Number.NaN,
				Number.NaN,
				{ width: -100, height: 0 },
			);
			for (const value of bounds) {
				expect(Number.isFinite(value)).toBe(true);
			}
			expect(bounds[0]).toBeLessThan(bounds[2]);
			expect(bounds[1]).toBeLessThan(bounds[3]);
		});
	});

	describe("clampPointToViewportPerimeter", () => {
		const size = { width: 1000, height: 800 };
		const padding = { top: 20, right: 80, bottom: 50, left: 20 };
		// Inner box: x in [20, 920] (ox = 470), y in [20, 750] (oy = 385)

		it("clamps points along all 4 edges with exact cardinal bearings", () => {
			const north = clampPointToViewportPerimeter(
				{ x: 470, y: -500 },
				size,
				padding,
			);
			expect(north.edge).toBe("top");
			expect(north.x).toBeCloseTo(470, 5);
			expect(north.y).toBe(20);
			expect(north.bearingDeg).toBeCloseTo(0, 4);

			const east = clampPointToViewportPerimeter(
				{ x: 2000, y: 385 },
				size,
				padding,
			);
			expect(east.edge).toBe("right");
			expect(east.x).toBe(920);
			expect(east.y).toBeCloseTo(385, 5);
			expect(east.bearingDeg).toBeCloseTo(90, 4);

			const south = clampPointToViewportPerimeter(
				{ x: 470, y: 2000 },
				size,
				padding,
			);
			expect(south.edge).toBe("bottom");
			expect(south.x).toBeCloseTo(470, 5);
			expect(south.y).toBe(750);
			expect(south.bearingDeg).toBeCloseTo(180, 4);

			const west = clampPointToViewportPerimeter(
				{ x: -500, y: 385 },
				size,
				padding,
			);
			expect(west.edge).toBe("left");
			expect(west.x).toBe(20);
			expect(west.y).toBeCloseTo(385, 5);
			expect(west.bearingDeg).toBeCloseTo(270, 4);
		});

		it("handles exact corners deterministically without NaN", () => {
			// Exact diagonal ray through top-right corner (920, 20) from (470, 385): dx=450, dy=-365
			const topRight = clampPointToViewportPerimeter(
				{ x: 470 + 450 * 3, y: 385 - 365 * 3 },
				size,
				padding,
			);
			expect(topRight.edge).toBe("top");
			expect(topRight.x).toBeCloseTo(920, 5);
			expect(topRight.y).toBe(20);
			expect(topRight.bearingDeg).toBeGreaterThan(0);
			expect(topRight.bearingDeg).toBeLessThan(90);

			// Exact diagonal ray through bottom-left corner (20, 750): dx=-450, dy=+365
			const bottomLeft = clampPointToViewportPerimeter(
				{ x: 470 - 450 * 2, y: 385 + 365 * 2 },
				size,
				padding,
			);
			expect(bottomLeft.edge).toBe("bottom");
			expect(bottomLeft.x).toBeCloseTo(20, 5);
			expect(bottomLeft.y).toBe(750);
			expect(bottomLeft.bearingDeg).toBeGreaterThan(180);
			expect(bottomLeft.bearingDeg).toBeLessThan(270);
		});

		it("handles exact center, non-finite inputs, zero-size containers, and narrow viewports", () => {
			const centerClamped = clampPointToViewportPerimeter(
				{ x: 470, y: 385 },
				size,
				padding,
			);
			expect(centerClamped).toEqual({
				x: 470,
				y: 20,
				edge: "top",
				bearingDeg: 0,
			});

			const nanClamped = clampPointToViewportPerimeter(
				{ x: Number.NaN, y: Number.POSITIVE_INFINITY },
				{ width: 0, height: -50 },
			);
			expect(Number.isFinite(nanClamped.x)).toBe(true);
			expect(Number.isFinite(nanClamped.y)).toBe(true);
			expect(nanClamped.y).toBe(DEFAULT_EDGE_CLAMP_PADDING.top);

			const narrow = clampPointToViewportPerimeter(
				{ x: 500, y: -100 },
				{ width: 80, height: 60 },
				DEFAULT_EDGE_CLAMP_PADDING,
			);
			expect(narrow.x).toBeGreaterThanOrEqual(0);
			expect(narrow.x).toBeLessThanOrEqual(80);
			expect(narrow.y).toBeGreaterThanOrEqual(0);
			expect(narrow.y).toBeLessThanOrEqual(60);
		});

		it("pushes indicators clear of top-left HUD exclusion rect", () => {
			const clamped = clampPointToViewportPerimeter(
				{ x: 100, y: -200 },
				size,
				padding,
				[{ left: 0, top: 0, right: 340, bottom: 240 }],
			);
			expect(clamped.edge).toBe("top");
			expect(clamped.x).toBeGreaterThanOrEqual(352);
		});
	});

	describe("deoverlapEdgeIndicators and partitionStationsByViewport", () => {
		it("separates stacked edge indicators along the same edge without exceeding bounds", () => {
			const size = { width: 800, height: 600 };
			const spread = deoverlapEdgeIndicators(
				[
					{ x: 200, y: 24, edge: "top", bearingDeg: 0 },
					{ x: 205, y: 24, edge: "top", bearingDeg: 5 },
					{ x: 210, y: 24, edge: "top", bearingDeg: 10 },
				],
				size,
				DEFAULT_EDGE_CLAMP_PADDING,
				48,
			);
			expect(spread[1].x - spread[0].x).toBeGreaterThanOrEqual(47.9);
			expect(spread[2].x - spread[1].x).toBeGreaterThanOrEqual(47.9);
			for (const item of spread) {
				expect(item.x).toBeGreaterThanOrEqual(DEFAULT_EDGE_CLAMP_PADDING.left);
				expect(item.x).toBeLessThanOrEqual(
					size.width - DEFAULT_EDGE_CLAMP_PADDING.right,
				);
			}
		});

		it("partitions Clorinda catalog stations cleanly between in-bounds and out-of-bounds", () => {
			const wideClorindaBounds = [-57.86, -25.4, -57.52, -25.16] as const;
			const result = partitionStationsByViewport(STATION_CATALOG, {
				center: CLORINDA_CENTER,
				zoom: 11.5,
				bearing: 0,
				bounds: wideClorindaBounds,
				containerSize: { width: 1024, height: 768 },
			});

			const inIds = new Set(result.inBounds.map((item) => item.station.id));
			const outIds = new Set(result.outOfBounds.map((item) => item.station.id));

			expect(inIds).toEqual(
				new Set([
					"ina-puerto-pilcomayo-sat",
					"ina-puerto-pilcomayo-pna",
					"dmh-asuncion",
					"dmh-remanso",
					"dmh-ita-enramada",
				]),
			);
			expect(outIds).toEqual(
				new Set([
					"dmh-villeta",
					"ina-formosa-sat",
					"ina-villa-guemes",
					"ina-mision-la-paz",
					"dmh-concepcion",
				]),
			);

			for (const indicator of result.outOfBounds) {
				expect(Number.isFinite(indicator.x)).toBe(true);
				expect(Number.isFinite(indicator.y)).toBe(true);
				expect(indicator.bearingDeg).toBeGreaterThanOrEqual(0);
				expect(indicator.bearingDeg).toBeLessThan(360);
			}
		});

		it("never pulls top-edge indicators back inside HUD exclusion rect during de-overlap (500x400 probe)", () => {
			const size = { width: 500, height: 400 };
			const hudRect: HudExclusionRect = {
				left: 0,
				top: 0,
				right: 344,
				bottom: 240,
			};
			const clampedPoints = [356, 390, 410, 420].map((x) =>
				clampPointToViewportPerimeter(
					{ x, y: -500 },
					size,
					DEFAULT_EDGE_CLAMP_PADDING,
					[hudRect],
				),
			);
			const box = resolveClampBox(size, DEFAULT_EDGE_CLAMP_PADDING);

			const spreadWithScalarGap = deoverlapEdgeIndicators(
				clampedPoints,
				size,
				DEFAULT_EDGE_CLAMP_PADDING,
				48,
				[hudRect],
			);
			for (const item of spreadWithScalarGap) {
				const insideHud =
					item.x >= hudRect.left &&
					item.x <= hudRect.right &&
					item.y >= hudRect.top &&
					item.y <= hudRect.bottom;
				expect(insideHud).toBe(false);
				expect(item.x).toBeGreaterThanOrEqual(box.xMin);
				expect(item.x).toBeLessThanOrEqual(box.xMax);
			}

			const spreadWithOptions = deoverlapEdgeIndicators(
				clampedPoints,
				size,
				DEFAULT_EDGE_CLAMP_PADDING,
				{ exclusionRects: [hudRect] },
			);
			for (const item of spreadWithOptions) {
				expect(item.x).toBeGreaterThan(hudRect.right);
				expect(item.x).toBeLessThanOrEqual(box.xMax);
			}
		});

		it("keeps all STATION_CATALOG edge indicators clear of expanded HUD on 320x480, 375x667, and 1024x768 at zoom 13.5", () => {
			const viewports = [
				{ width: 320, height: 480 },
				{ width: 375, height: 667 },
				{ width: 1024, height: 768 },
			];

			for (const containerSize of viewports) {
				const hudRect = resolveDefaultTopLeftHudExclusion(containerSize, true);
				const result = partitionStationsByViewport(
					STATION_CATALOG,
					{
						center: CLORINDA_CENTER,
						zoom: CLORINDA_DEFAULT_ZOOM,
						bearing: 0,
						containerSize,
					},
					{ exclusionRects: [hudRect] },
				);

				expect(result.outOfBounds.length).toBeGreaterThan(0);
				for (const indicator of result.outOfBounds) {
					const insideHud =
						indicator.x >= hudRect.left &&
						indicator.x <= hudRect.right &&
						indicator.y >= hudRect.top &&
						indicator.y <= hudRect.bottom;
					expect(insideHud).toBe(false);
				}
			}

			// Specifically verify narrow mobile top-edge ray shifts cleanly outside HUD
			const mobileHud = resolveDefaultTopLeftHudExclusion(
				{ width: 375, height: 667 },
				true,
			);
			const mobileTopClamped = clampPointToViewportPerimeter(
				{ x: 200, y: -500 },
				{ width: 375, height: 667 },
				DEFAULT_EDGE_CLAMP_PADDING,
				[mobileHud],
				{
					horizontalHalfWidth: DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
					verticalHalfHeight: 22,
				},
			);
			expect(
				mobileTopClamped.x >= mobileHud.left &&
					mobileTopClamped.x <= mobileHud.right &&
					mobileTopClamped.y >= mobileHud.top &&
					mobileTopClamped.y <= mobileHud.bottom,
			).toBe(false);
		});

		it("enforces horizontal spacing and clears MapControls on corner-adjacent top/bottom rays", () => {
			const desktopSize = { width: 1024, height: 768 };
			const hudRect = resolveDefaultTopLeftHudExclusion(desktopSize, true);
			const result = partitionStationsByViewport(
				STATION_CATALOG,
				{
					center: CLORINDA_CENTER,
					zoom: CLORINDA_DEFAULT_ZOOM,
					bearing: 0,
					containerSize: desktopSize,
				},
				{ exclusionRects: [hudRect] },
			);

			const bottomIndicators = result.outOfBounds
				.filter((item) => item.edge === "bottom")
				.sort((a, b) => a.x - b.x);
			expect(bottomIndicators.length).toBeGreaterThanOrEqual(2);
			for (let i = 1; i < bottomIndicators.length; i += 1) {
				expect(
					bottomIndicators[i].x - bottomIndicators[i - 1].x,
				).toBeGreaterThanOrEqual(DEFAULT_HORIZONTAL_EDGE_MIN_GAP - 0.1);
			}

			// Corner-adjacent rays near top-right and bottom-right must clear MapControls (x >= 958)
			const cornerResult = partitionStationsByViewport(
				[
					{ id: "ne-corner", coordinates: [-57.64, -25.22] },
					{ id: "se-corner", coordinates: [-57.64, -25.35] },
				],
				{
					center: CLORINDA_CENTER,
					zoom: CLORINDA_DEFAULT_ZOOM,
					bearing: 0,
					containerSize: desktopSize,
				},
				{ exclusionRects: [hudRect] },
			);
			const box = resolveClampBox(desktopSize, DEFAULT_EDGE_CLAMP_PADDING);
			for (const indicator of cornerResult.outOfBounds) {
				if (indicator.edge === "top" || indicator.edge === "bottom") {
					expect(
						indicator.x + DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
					).toBeLessThanOrEqual(box.xMax);
					expect(
						indicator.x - DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
					).toBeGreaterThanOrEqual(box.xMin);
				}
			}
		});
	});
});
