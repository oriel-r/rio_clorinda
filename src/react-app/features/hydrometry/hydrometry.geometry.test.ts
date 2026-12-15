import { describe, expect, it } from "vitest";
import {
	type ClampedEdgePoint,
	clampPointToViewportPerimeter,
	computeMercatorViewportBounds,
	DEFAULT_EDGE_CLAMP_PADDING,
	DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
	DEFAULT_HORIZONTAL_EDGE_MIN_GAP,
	DEFAULT_VERTICAL_EDGE_HALF_HEIGHT,
	DEFAULT_VIEWPORT_SIZE,
	deoverlapEdgeIndicators,
	type HudExclusionRect,
	isPointInViewportBounds,
	partitionStationsByViewport,
	projectLngLatToViewport,
	resolveClampBox,
	resolveDefaultTopLeftHudExclusion,
	type ViewportEdge,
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

	describe("resolveDefaultTopLeftHudExclusion", () => {
		it("uses a full-width compact HUD below the sm breakpoint", () => {
			const collapsed = resolveDefaultTopLeftHudExclusion(
				{ width: 390, height: 844 },
				false,
			);
			expect(collapsed).toEqual({
				left: 12,
				top: 12,
				right: 378,
				bottom: 76,
			});

			const expanded = resolveDefaultTopLeftHudExclusion(
				{ width: 390, height: 844 },
				true,
			);
			expect(expanded).toEqual({
				left: 12,
				top: 12,
				right: 378,
				bottom: 364,
			});
		});

		it("keeps the fixed desktop HUD width and height", () => {
			const hud = resolveDefaultTopLeftHudExclusion(
				{ width: 1024, height: 768 },
				true,
			);
			expect(hud).toEqual({
				left: 12,
				top: 12,
				right: 332,
				bottom: 368,
			});
		});

		it("scales the desktop HUD exclusion with the font scale", () => {
			const expanded = resolveDefaultTopLeftHudExclusion(
				{ width: 1024, height: 768 },
				true,
				1.5,
			);
			expect(expanded).toEqual({
				left: 18,
				top: 18,
				right: 498,
				bottom: 552,
			});

			const collapsed = resolveDefaultTopLeftHudExclusion(
				{ width: 1024, height: 768 },
				false,
				1.5,
			);
			expect(collapsed).toEqual({
				left: 18,
				top: 18,
				right: 498,
				bottom: 120,
			});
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

			const spreadWithOptionsAnchor = deoverlapEdgeIndicators(
				clampedPoints,
				size,
				DEFAULT_EDGE_CLAMP_PADDING,
				{
					exclusionRects: [hudRect],
					horizontalHalfWidth: 0,
					verticalHalfHeight: 0,
				},
			);
			for (const item of spreadWithOptionsAnchor) {
				expect(item.x).toBeGreaterThan(hudRect.right);
				expect(item.x).toBeLessThanOrEqual(box.xMax);
			}

			const spreadWithOptions = deoverlapEdgeIndicators(
				clampedPoints,
				size,
				DEFAULT_EDGE_CLAMP_PADDING,
				{ exclusionRects: [hudRect] },
			);
			for (const item of spreadWithOptions) {
				const fp = {
					left:
						item.edge === "top" || item.edge === "bottom"
							? item.x - DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH
							: item.edge === "left"
								? item.x
								: item.x - DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH * 2,
					top:
						item.edge === "left" || item.edge === "right"
							? item.y - DEFAULT_VERTICAL_EDGE_HALF_HEIGHT
							: item.edge === "top"
								? item.y
								: item.y - DEFAULT_VERTICAL_EDGE_HALF_HEIGHT * 2,
					right:
						item.edge === "top" || item.edge === "bottom"
							? item.x + DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH
							: item.edge === "left"
								? item.x + DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH * 2
								: item.x,
					bottom:
						item.edge === "left" || item.edge === "right"
							? item.y + DEFAULT_VERTICAL_EDGE_HALF_HEIGHT
							: item.edge === "top"
								? item.y + DEFAULT_VERTICAL_EDGE_HALF_HEIGHT * 2
								: item.y,
				};
				const overlapsHud =
					fp.right > hudRect.left &&
					fp.left < hudRect.right &&
					fp.bottom > hudRect.top &&
					fp.top < hudRect.bottom;
				expect(overlapsHud).toBe(false);
				expect(item.x).toBeGreaterThanOrEqual(box.xMin);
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

		function footprintForIndicator(
			x: number,
			y: number,
			edge: ViewportEdge,
			hHalf = DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
			vHalf = DEFAULT_VERTICAL_EDGE_HALF_HEIGHT,
		): HudExclusionRect {
			switch (edge) {
				case "top":
					return { left: x - hHalf, top: y, right: x + hHalf, bottom: y + vHalf * 2 };
				case "bottom":
					return { left: x - hHalf, top: y - vHalf * 2, right: x + hHalf, bottom: y };
				case "left":
					return { left: x, top: y - vHalf, right: x + hHalf * 2, bottom: y + vHalf };
				case "right":
					return { left: x - hHalf * 2, top: y - vHalf, right: x, bottom: y + vHalf };
			}
		}

		function rectsOverlap(a: HudExclusionRect, b: HudExclusionRect): boolean {
			return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
		}

		it("resolves adjacent-edge corner collisions and narrow cross-edge collisions in deoverlapEdgeIndicators", () => {
			const tablet = { width: 768, height: 1024 };
			const cornerResolved = deoverlapEdgeIndicators(
				[
					{ x: 616, y: 972, edge: "bottom", bearingDeg: 170 },
					{ x: 688, y: 972, edge: "right", bearingDeg: 140 },
					{ x: 688, y: 920, edge: "right", bearingDeg: 135 },
					{ x: 616, y: 24, edge: "top", bearingDeg: 15 },
					{ x: 688, y: 24, edge: "right", bearingDeg: 40 },
				],
				tablet,
				DEFAULT_EDGE_CLAMP_PADDING,
			);

			for (let i = 0; i < cornerResolved.length; i += 1) {
				const fpA = footprintForIndicator(
					cornerResolved[i].x,
					cornerResolved[i].y,
					cornerResolved[i].edge,
				);
				for (let j = i + 1; j < cornerResolved.length; j += 1) {
					const fpB = footprintForIndicator(
						cornerResolved[j].x,
						cornerResolved[j].y,
						cornerResolved[j].edge,
					);
					expect(rectsOverlap(fpA, fpB)).toBe(false);
				}
			}

			const narrow = { width: 360, height: 640 };
			const crossEdgeResolved = deoverlapEdgeIndicators(
				[
					{ x: 24, y: 402, edge: "left", bearingDeg: 270 },
					{ x: 280, y: 402, edge: "right", bearingDeg: 90 },
				],
				narrow,
				DEFAULT_EDGE_CLAMP_PADDING,
			);
			const leftFp = footprintForIndicator(
				crossEdgeResolved[0].x,
				crossEdgeResolved[0].y,
				crossEdgeResolved[0].edge,
			);
			const rightFp = footprintForIndicator(
				crossEdgeResolved[1].x,
				crossEdgeResolved[1].y,
				crossEdgeResolved[1].edge,
			);
			expect(rectsOverlap(leftFp, rightFp)).toBe(false);
		});

		it("produces 0 pairwise footprint overlaps on 768x1024, 1024x768, 1280x720, and 1440x900 across zooms 11.5..15.5 and bearings 0, 90, 180", () => {
			const viewports = [
				{ width: 768, height: 1024 },
				{ width: 1024, height: 768 },
				{ width: 1280, height: 720 },
				{ width: 1440, height: 900 },
			];
			const zooms = [11.5, 12.5, 13.5, 14.5, 15.5];
			const bearings = [0, 90, 180];

			for (const containerSize of viewports) {
				const hudRect = resolveDefaultTopLeftHudExclusion(containerSize, true);
				for (const bearing of bearings) {
					for (const zoom of zooms) {
						const result = partitionStationsByViewport(
							STATION_CATALOG,
							{
								center: CLORINDA_CENTER,
								zoom,
								bearing,
								containerSize,
							},
							{ exclusionRects: [hudRect] },
						);

						const footprints = result.outOfBounds.map((ind) => ({
							id: ind.station.id,
							edge: ind.edge,
							fp: footprintForIndicator(ind.x, ind.y, ind.edge),
						}));

						for (const item of footprints) {
							expect(Number.isFinite(item.fp.left)).toBe(true);
							expect(Number.isFinite(item.fp.top)).toBe(true);
							expect(Number.isFinite(item.fp.right)).toBe(true);
							expect(Number.isFinite(item.fp.bottom)).toBe(true);
							expect(item.fp.left).toBeGreaterThanOrEqual(0);
							expect(item.fp.top).toBeGreaterThanOrEqual(0);
							expect(item.fp.right).toBeLessThanOrEqual(containerSize.width);
							expect(item.fp.bottom).toBeLessThanOrEqual(containerSize.height);
							expect(rectsOverlap(item.fp, hudRect)).toBe(false);
						}

						for (let i = 0; i < footprints.length; i += 1) {
							for (let j = i + 1; j < footprints.length; j += 1) {
								expect(
									rectsOverlap(footprints[i].fp, footprints[j].fp),
								).toBe(false);
							}
						}
					}
				}
			}
		});

		it("handles narrow mobile viewports (360x640, 375x667) gracefully without NaN, Infinity, or out-of-container footprints", () => {
			const narrowViewports = [
				{ width: 360, height: 640 },
				{ width: 375, height: 667 },
			];
			const zooms = [11.5, 12.5, 13.5, 14.5, 15.5];
			const bearings = [0, 90, 180];

			for (const containerSize of narrowViewports) {
				const expandedHud = resolveDefaultTopLeftHudExclusion(
					containerSize,
					true,
				);
				const collapsedHud = resolveDefaultTopLeftHudExclusion(
					containerSize,
					false,
				);
				for (const hudRect of [expandedHud, collapsedHud]) {
					for (const bearing of bearings) {
						for (const zoom of zooms) {
							const result = partitionStationsByViewport(
								STATION_CATALOG,
								{
									center: CLORINDA_CENTER,
									zoom,
									bearing,
									containerSize,
								},
								{ exclusionRects: [hudRect] },
							);

							for (const ind of result.outOfBounds) {
								expect(Number.isFinite(ind.x)).toBe(true);
								expect(Number.isFinite(ind.y)).toBe(true);
								expect(Number.isFinite(ind.bearingDeg)).toBe(true);
								const fp = footprintForIndicator(ind.x, ind.y, ind.edge);
								expect(fp.left).toBeGreaterThanOrEqual(0);
								expect(fp.top).toBeGreaterThanOrEqual(0);
								expect(fp.right).toBeLessThanOrEqual(containerSize.width);
								expect(fp.bottom).toBeLessThanOrEqual(containerSize.height);
								const anchorInsideHud =
									ind.x >= hudRect.left &&
									ind.x <= hudRect.right &&
									ind.y >= hudRect.top &&
									ind.y <= hudRect.bottom;
								expect(anchorInsideHud).toBe(false);
							}
						}
					}
				}
			}
		});

		it("produces 0 pairwise and HUD overlaps on 844x390 (b=180, z=12.5..14.5), 390x844 (b=0, z=11.5..12.5), 640x360/667x375 (b=0, z=12.5), and full 768x1024..1440x900 rotated sweep", () => {
			const assertZeroOverlaps = (
				indicators: ReadonlyArray<{ x: number; y: number; edge: ViewportEdge }>,
				hudRect: HudExclusionRect,
				containerSize: { width: number; height: number },
			) => {
				const fps = indicators.map((ind) =>
					footprintForIndicator(ind.x, ind.y, ind.edge),
				);
				for (const fp of fps) {
					expect(fp.left).toBeGreaterThanOrEqual(0);
					expect(fp.top).toBeGreaterThanOrEqual(0);
					expect(fp.right).toBeLessThanOrEqual(containerSize.width);
					expect(fp.bottom).toBeLessThanOrEqual(containerSize.height);
					expect(rectsOverlap(fp, hudRect)).toBe(false);
				}
				for (let i = 0; i < fps.length; i += 1) {
					for (let j = i + 1; j < fps.length; j += 1) {
						expect(rectsOverlap(fps[i], fps[j])).toBe(false);
					}
				}
			};

			// Landscape mobile 844x390 (b=180, z=12.5..14.5)
			const landscape844 = { width: 844, height: 390 };
			for (const expanded of [true, false]) {
				const hud = resolveDefaultTopLeftHudExclusion(landscape844, expanded);
				for (const zoom of [12.5, 13.5, 14.5]) {
					const res = partitionStationsByViewport(
						STATION_CATALOG,
						{
							center: CLORINDA_CENTER,
							zoom,
							bearing: 180,
							containerSize: landscape844,
						},
						{ exclusionRects: [hud] },
					);
					assertZeroOverlaps(res.outOfBounds, hud, landscape844);
				}
			}

			// Portrait mobile 390x844 (b=0, z=11.5..12.5): collapsed HUD fits all 10; expanded HUD fits 9 without overlap
			const portrait390 = { width: 390, height: 844 };
			for (const zoom of [11.5, 12.5]) {
				const collapsedHud = resolveDefaultTopLeftHudExclusion(
					portrait390,
					false,
				);
				const resCollapsed = partitionStationsByViewport(
					STATION_CATALOG,
					{
						center: CLORINDA_CENTER,
						zoom,
						bearing: 0,
						containerSize: portrait390,
					},
					{ exclusionRects: [collapsedHud] },
				);
				assertZeroOverlaps(resCollapsed.outOfBounds, collapsedHud, portrait390);

				const expandedHud = resolveDefaultTopLeftHudExclusion(portrait390, true);
				const resExpanded9 = partitionStationsByViewport(
					STATION_CATALOG.slice(0, 9),
					{
						center: CLORINDA_CENTER,
						zoom,
						bearing: 0,
						containerSize: portrait390,
					},
					{ exclusionRects: [expandedHud] },
				);
				assertZeroOverlaps(resExpanded9.outOfBounds, expandedHud, portrait390);
			}

			// Compact landscape 640x360 & 667x375 (b=0, z=12.5): collapsed HUD fits all 10; expanded HUD fits 8 without overlap & never overlaps HUD for 10
			for (const compactSize of [
				{ width: 640, height: 360 },
				{ width: 667, height: 375 },
			]) {
				const collapsedHud = resolveDefaultTopLeftHudExclusion(
					compactSize,
					false,
				);
				const resCollapsed = partitionStationsByViewport(
					STATION_CATALOG,
					{
						center: CLORINDA_CENTER,
						zoom: 12.5,
						bearing: 0,
						containerSize: compactSize,
					},
					{ exclusionRects: [collapsedHud] },
				);
				assertZeroOverlaps(resCollapsed.outOfBounds, collapsedHud, compactSize);

				const expandedHud = resolveDefaultTopLeftHudExclusion(compactSize, true);
				const resExpanded8 = partitionStationsByViewport(
					STATION_CATALOG.slice(0, 8),
					{
						center: CLORINDA_CENTER,
						zoom: 12.5,
						bearing: 0,
						containerSize: compactSize,
					},
					{ exclusionRects: [expandedHud] },
				);
				assertZeroOverlaps(resExpanded8.outOfBounds, expandedHud, compactSize);

				const resExpandedAll = partitionStationsByViewport(
					STATION_CATALOG,
					{
						center: CLORINDA_CENTER,
						zoom: 12.5,
						bearing: 0,
						containerSize: compactSize,
					},
					{ exclusionRects: [expandedHud] },
				);
				for (const ind of resExpandedAll.outOfBounds) {
					expect(
						rectsOverlap(
							footprintForIndicator(ind.x, ind.y, ind.edge),
							expandedHud,
						),
					).toBe(false);
				}
			}

			// Full tablet/desktop rotated sweep 768x1024..1440x900 (b=0..315, z=10..15.5)
			const desktopSizes = [
				{ width: 768, height: 1024 },
				{ width: 1024, height: 768 },
				{ width: 1280, height: 720 },
				{ width: 1440, height: 900 },
			];
			const bearings = [0, 45, 90, 135, 180, 225, 270, 315];
			const zooms = [10, 11.5, 12.5, 13.5, 14.5, 15.5];
			for (const desktopSize of desktopSizes) {
				const hud = resolveDefaultTopLeftHudExclusion(desktopSize, true);
				for (const bearing of bearings) {
					for (const zoom of zooms) {
						const res = partitionStationsByViewport(
							STATION_CATALOG,
							{
								center: CLORINDA_CENTER,
								zoom,
								bearing,
								containerSize: desktopSize,
							},
							{ exclusionRects: [hud] },
						);
						assertZeroOverlaps(res.outOfBounds, hud, desktopSize);
					}
				}
			}
		});

		it("spills direct top-edge indicators clear of HUD on narrow mobile viewports (320x568, 375x667)", () => {
			for (const size of [
				{ width: 320, height: 568 },
				{ width: 375, height: 667 },
			]) {
				const hud = resolveDefaultTopLeftHudExclusion(size, true);
				const resolved = deoverlapEdgeIndicators(
					[
						{ x: 100, y: 24, edge: "top", bearingDeg: 350 },
						{ x: 140, y: 24, edge: "top", bearingDeg: 10 },
					],
					size,
					DEFAULT_EDGE_CLAMP_PADDING,
					{ exclusionRects: [hud] },
				);

				expect(resolved).toHaveLength(2);
				for (const item of resolved) {
					expect(item.edge).not.toBe("top");
					const fp = footprintForIndicator(item.x, item.y, item.edge);
					expect(rectsOverlap(fp, hud)).toBe(false);
				}
				expect(
					rectsOverlap(
						footprintForIndicator(resolved[0].x, resolved[0].y, resolved[0].edge),
						footprintForIndicator(resolved[1].x, resolved[1].y, resolved[1].edge),
					),
				).toBe(false);
			}
		});

		it("never rounds interval capacity up on 288 - 0.5e-6 boundary with zero padding", () => {
			const resolved = deoverlapEdgeIndicators(
				[
					{ x: 100, y: 600, edge: "bottom", bearingDeg: 180 },
					{ x: 180, y: 600, edge: "bottom", bearingDeg: 180 },
				],
				{ width: 288 - 0.5e-6, height: 600 },
				{ top: 0, right: 0, bottom: 0, left: 0 },
			);

			expect(resolved).toHaveLength(2);
			const fp0 = footprintForIndicator(
				resolved[0].x,
				resolved[0].y,
				resolved[0].edge,
			);
			const fp1 = footprintForIndicator(
				resolved[1].x,
				resolved[1].y,
				resolved[1].edge,
			);
			expect(rectsOverlap(fp0, fp1)).toBe(false);
			expect(resolved.filter((item) => item.edge === "bottom")).toHaveLength(1);
		});

		it("handles reverse-edge spilling, anchorOnlyFallbacks, and unplacedOverflow saturation paths", () => {
			// Reverse-edge spill: "right" (edgeIdx=2) overflows past full "left" onto "bottom" / "top" (earlier in edgeOrder)
			const shortWide = { width: 800, height: 220 };
			const reverseSpillInputs: ClampedEdgePoint[] = [
				{ x: 720, y: 70, edge: "right", bearingDeg: 75 },
				{ x: 720, y: 85, edge: "right", bearingDeg: 85 },
				{ x: 720, y: 100, edge: "right", bearingDeg: 90 },
				{ x: 720, y: 115, edge: "right", bearingDeg: 95 },
				{ x: 720, y: 130, edge: "right", bearingDeg: 105 },
				{ x: 24, y: 70, edge: "left", bearingDeg: 260 },
				{ x: 24, y: 95, edge: "left", bearingDeg: 270 },
				{ x: 24, y: 120, edge: "left", bearingDeg: 280 },
			];
			const rightToHoriz = deoverlapEdgeIndicators(
				reverseSpillInputs,
				shortWide,
				DEFAULT_EDGE_CLAMP_PADDING,
			);
			expect(
				rightToHoriz.some(
					(item) => item.edge === "bottom" || item.edge === "top",
				),
			).toBe(true);
			for (let i = 0; i < rightToHoriz.length; i += 1) {
				const fpA = footprintForIndicator(
					rightToHoriz[i].x,
					rightToHoriz[i].y,
					rightToHoriz[i].edge,
				);
				for (let j = i + 1; j < rightToHoriz.length; j += 1) {
					const fpB = footprintForIndicator(
						rightToHoriz[j].x,
						rightToHoriz[j].y,
						rightToHoriz[j].edge,
					);
					expect(rectsOverlap(fpA, fpB)).toBe(false);
				}
			}

			// anchorOnlyFallbacks: HUD covers all full-footprint candidates while leaving edge anchor clear
			const tightSize = { width: 320, height: 260 };
			const tightHud: HudExclusionRect = {
				left: 0,
				top: 0,
				right: 225,
				bottom: 195,
			};
			const anchorOnlyClamped = clampPointToViewportPerimeter(
				{ x: 100, y: -300 },
				tightSize,
				DEFAULT_EDGE_CLAMP_PADDING,
				[tightHud],
				{
					horizontalHalfWidth: DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
					verticalHalfHeight: DEFAULT_VERTICAL_EDGE_HALF_HEIGHT,
				},
			);
			const anchorInsideHud =
				anchorOnlyClamped.x >= tightHud.left &&
				anchorOnlyClamped.x <= tightHud.right &&
				anchorOnlyClamped.y >= tightHud.top &&
				anchorOnlyClamped.y <= tightHud.bottom;
			expect(anchorInsideHud).toBe(false);

			// Total HUD coverage fallback in applyExclusionRects & unplacedOverflow
			const fullHud: HudExclusionRect = { left: 0, top: 0, right: 400, bottom: 400 };
			const fullHudClamped = clampPointToViewportPerimeter(
				{ x: 200, y: -100 },
				{ width: 320, height: 260 },
				DEFAULT_EDGE_CLAMP_PADDING,
				[fullHud],
				{
					horizontalHalfWidth: DEFAULT_HORIZONTAL_EDGE_HALF_WIDTH,
					verticalHalfHeight: DEFAULT_VERTICAL_EDGE_HALF_HEIGHT,
				},
			);
			expect(Number.isFinite(fullHudClamped.x)).toBe(true);
			expect(Number.isFinite(fullHudClamped.y)).toBe(true);

			// unplacedOverflow saturation with HUD-free edges vs total-HUD-coverage
			const tiny = { width: 320, height: 480 };
			const tinyHud = resolveDefaultTopLeftHudExclusion(tiny, true);
			const saturatedInputs = Array.from({ length: 12 }, (_, idx) => ({
				x: idx % 2 === 0 ? 24 : 240,
				y: 360 + idx * 8,
				edge: (idx % 2 === 0 ? "left" : "right") as ViewportEdge,
				bearingDeg: idx * 30,
			}));
			const saturatedResult = deoverlapEdgeIndicators(
				saturatedInputs,
				tiny,
				DEFAULT_EDGE_CLAMP_PADDING,
				{ exclusionRects: [tinyHud] },
			);
			expect(saturatedResult).toHaveLength(12);
			for (const item of saturatedResult) {
				const fp = footprintForIndicator(item.x, item.y, item.edge);
				expect(rectsOverlap(fp, tinyHud)).toBe(false);
			}

			const allCoveredResult = deoverlapEdgeIndicators(
				saturatedInputs.slice(0, 4),
				{ width: 320, height: 260 },
				DEFAULT_EDGE_CLAMP_PADDING,
				{ exclusionRects: [fullHud] },
			);
			expect(allCoveredResult).toHaveLength(4);
			for (const item of allCoveredResult) {
				expect(Number.isFinite(item.x)).toBe(true);
				expect(Number.isFinite(item.y)).toBe(true);
			}
		});
	});
});
