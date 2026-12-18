import "@testing-library/jest-dom/vitest";
import {
	act,
	fireEvent,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_BOUNDS,
	CLORINDA_MAX_ZOOM,
	CLORINDA_MIN_ZOOM,
	EXPECTED_STATION_CATALOG,
	type HydrometryStationSnapshot,
} from "../harness/contracts";
import {
	buildFloodWavePilcomayoSnapshot,
	buildPendingSnapshot,
	buildSnapshotResponse,
	buildTrendPointsRange,
} from "../harness/fixtures";
import {
	extractInlineOverlayPosition,
	findUpstreamTrendContainer,
	getEdgeIndicatorButtons,
	mountHydrometryApp,
	resetReactHarnessState,
} from "../harness/react-driver";

describe("React Hydrometry E2E — Tier 1 (Feature Coverage)", () => {
	afterEach(() => {
		resetReactHarnessState();
	});

	describe("FA6: Map Visualization — Reference Coordinates & Clamped Edge Indicators", () => {
		it("T1-FA6-01: initializes MapLibre at CLORINDA_CENTER/ZOOM/MAX_BOUNDS and fetches /api/hydrometry/snapshot", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});

			const map = app.getLatestMap();
			expect(map.initOptions.center).toEqual([...CLORINDA_CENTER]);
			expect(map.initOptions.zoom).toBe(CLORINDA_DEFAULT_ZOOM);
			expect(map.initOptions.minZoom).toBe(CLORINDA_MIN_ZOOM);
			expect(map.initOptions.maxZoom).toBe(CLORINDA_MAX_ZOOM);
			expect(map.initOptions.maxBounds).toEqual([
				[...CLORINDA_MAX_BOUNDS[0]],
				[...CLORINDA_MAX_BOUNDS[1]],
			]);
			expect(app.requestedUrls).toContain("/api/hydrometry/snapshot");
		});

		it("T1-FA6-02: renders all 4 in-bounds reference stations at exact catalog [lng, lat] coordinates", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			const inBoundsSpecs = EXPECTED_STATION_CATALOG.filter(
				(s) => s.inMaxBounds,
			);
			expect(inBoundsSpecs).toHaveLength(4);
			await waitFor(() => {
				const features = map.getAllGeoJsonPointFeatures();
				for (const spec of inBoundsSpecs) {
					const match = features.find(
						(f) =>
							Math.abs(f.coordinates[0] - spec.coordinates[0]) < 1e-4 &&
							Math.abs(f.coordinates[1] - spec.coordinates[1]) < 1e-4,
					);
					expect(
						match,
						`Expected GeoJSON map point for in-bounds station ${spec.id} at [${spec.coordinates.join(", ")}]`,
					).toBeDefined();
				}
			});
		});

		it("T1-FA6-03: renders clamped edge reference indicators for out-of-bounds stations with name and level", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
				expect(screen.getByText(/6\.74\s*m/i)).toBeInTheDocument();
				expect(screen.getByText(/Puerto Formosa/i)).toBeInTheDocument();
				expect(screen.getByText(/7\.22\s*m/i)).toBeInTheDocument();
				expect(screen.getByText(/Villa Gral\. Güemes/i)).toBeInTheDocument();
				expect(screen.getByText(/1\.23\s*m/i)).toBeInTheDocument();
			});
		});

		it("T1-FA6-04: transitions dmh-asuncion to an East edge indicator when panning west and restores it when recentered", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});
			const map = app.getLatestMap();

			// First cover CLORINDA_MAX_BOUNDS so Asunción is in-bounds
			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(
					9,
				);
			});

			// Pan west of Asunción (-57.64869) so Asunción is East out-of-bounds
			act(() => {
				map.setTestBounds(
					[
						[-57.85, -25.35],
						[-57.68, -25.22],
					],
					14,
				);
			});

			await waitFor(() => {
				const asuncionIndicators = getEdgeIndicatorButtons(/Asunción/i);
				expect(asuncionIndicators.length).toBeGreaterThan(0);
				const pos = extractInlineOverlayPosition(
					asuncionIndicators[0],
					1280,
					720,
				);
				expect(pos).not.toBeNull();
				expect(pos!.x).toBeGreaterThan(640);
				expect(pos!.x).toBeLessThanOrEqual(1280);
			});

			// Recenter across full bounds
			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				const asuncionButtons = getEdgeIndicatorButtons(/Asunción/i);
				expect(asuncionButtons).toHaveLength(0);
			});
		});

		it("T1-FA6-05: recalculates and clamps edge indicator positions cleanly on viewport resize", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
				viewportWidth: 1280,
				viewportHeight: 720,
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			});

			app.setViewportSize(640, 480);

			await waitFor(() => {
				const villetaBtn = getEdgeIndicatorButtons(/Villeta/i)[0];
				expect(villetaBtn).toBeDefined();
				const pos = extractInlineOverlayPosition(villetaBtn!, 640, 480);
				expect(pos).not.toBeNull();
				expect(pos!.x).toBeGreaterThanOrEqual(0);
				expect(pos!.x).toBeLessThanOrEqual(640);
				expect(pos!.y).toBeGreaterThanOrEqual(0);
				expect(pos!.y).toBeLessThanOrEqual(480);
			});
		});
	});

	describe("FA7: Map Visualization — 1-Week Upstream Trend UI & Station Detail Drawer", () => {
		it("T1-FA7-01: displays 1-week upstream trend cards for Pilcomayo (Misión La Paz) and Paraguay (Concepción)", async () => {
			await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});

			await waitFor(() => {
				const trendContainer = findUpstreamTrendContainer();
				expect(trendContainer).not.toBeNull();
				const scoped = within(trendContainer!);
				expect(scoped.getAllByText(/Misión La Paz/i).length).toBeGreaterThan(0);
				expect(scoped.getAllByText(/Concepción/i).length).toBeGreaterThan(0);
				expect(scoped.getAllByText(/3\.19\s*m/i).length).toBeGreaterThan(0);
				expect(scoped.getAllByText(/7\.54\s*m/i).length).toBeGreaterThan(0);
			});
		});

		it("T1-FA7-02: displays flood-rise approaching alert and 7-day trend visualization", async () => {
			await mountHydrometryApp({
				snapshot: buildFloodWavePilcomayoSnapshot(),
			});

			await waitFor(() => {
				const trendContainer = findUpstreamTrendContainer();
				expect(trendContainer).not.toBeNull();
				const scoped = within(trendContainer!);
				expect(scoped.getAllByText(/6\.10\s*m/i).length).toBeGreaterThan(0);
				expect(scoped.getAllByText(/3\.20\s*m/i).length).toBeGreaterThan(0);
				expect(
					scoped.getAllByText(
						/crecida|ascenso|subiendo|rising|flood\s*rise|aumento/i,
					).length,
				).toBeGreaterThan(0);
			});
		});

		it("T1-FA7-03: clicking an in-bounds station opens detail Drawer with reading, scaleSystem, thresholds, and observedAt", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(
					5,
				);
			});

			act(() => {
				const clicked = map.triggerClickOnStationFeature(
					"ina-puerto-pilcomayo-sat",
				);
				expect(clicked).toBe(true);
			});

			const dialog = await screen.findByRole("dialog");
			expect(within(dialog).getByText(/Puerto Pilcomayo/i)).toBeInTheDocument();
			expect(within(dialog).getByText(/7\.19\s*m/i)).toBeInTheDocument();
			expect(
				within(dialog).getAllByText(/INA_RHN_SAT_ZERO|RHN-SAT/i).length,
			).toBeGreaterThanOrEqual(2);
			expect(within(dialog).getByText("INA_RHN_SAT_ZERO")).toBeInTheDocument();
			expect(within(dialog).getByText(/7\.11/)).toBeInTheDocument();
		});

		it("T1-FA7-04: opening Asunción drawer displays official station metadata without correlation note", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(
					9,
				);
			});

			act(() => {
				const clicked = map.triggerClickOnStationFeature("dmh-asuncion");
				expect(clicked).toBe(true);
			});

			const dialog = await screen.findByRole("dialog");
			expect(within(dialog).getByText(/Asunción/i)).toBeInTheDocument();
			expect(within(dialog).getByText(/6\.63\s*m/i)).toBeInTheDocument();
			expect(within(dialog).getByText("DMH_ANNP_ZERO")).toBeInTheDocument();
			expect(
				within(dialog).queryByText(/Correlated via DMH Asunción/i),
			).not.toBeInTheDocument();
		});

		it("T1-FA7-05: clicking an out-of-bounds edge indicator opens station details without exceeding CLORINDA_MAX_BOUNDS", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			const villetaBtn = await waitFor(() => {
				const btn = getEdgeIndicatorButtons(/Villeta/i)[0];
				expect(btn).toBeDefined();
				return btn!;
			});

			fireEvent.click(villetaBtn);

			const dialog = await screen.findByRole("dialog");
			expect(within(dialog).getByText(/Villeta/i)).toBeInTheDocument();
			expect(within(dialog).getByText(/6\.74\s*m/i)).toBeInTheDocument();
		});
	});

	describe("FA8: Scope Exclusion — No Historical or Filtered Data Access (React UI)", () => {
		it("T1-FA8-03: renders zero search inputs or river/country/agency/status filter controls", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});

			await waitFor(() => {
				expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			});

			expect(app.renderResult.container.querySelectorAll("select")).toHaveLength(
				0,
			);
			expect(
				app.renderResult.container.querySelectorAll(
					'input[type="search"], input[type="checkbox"], input[type="radio"]',
				),
			).toHaveLength(0);
			expect(screen.queryAllByRole("combobox")).toHaveLength(0);
			expect(screen.queryAllByRole("searchbox")).toHaveLength(0);
		});

		it("T1-FA8-04: renders zero date/datetime-local inputs or historical archive controls", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});

			await waitFor(() => {
				expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			});

			expect(
				app.renderResult.container.querySelectorAll(
					'input[type="date"], input[type="datetime-local"], input[type="month"], input[type="week"]',
				),
			).toHaveLength(0);
			expect(
				screen.queryByRole("button", { name: /histórico|history|filtrar/i }),
			).toBeNull();
		});

		it("T1-FA8-05: issues fetch requests strictly to bare /api/hydrometry/snapshot with empty query string", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});

			await waitFor(() => {
				expect(app.requestedUrls.length).toBeGreaterThan(0);
			});

			for (const url of app.requestedUrls) {
				expect(url).toBe("/api/hydrometry/snapshot");
			}
		});
	});
});

describe("React Hydrometry E2E — Tier 2 (Boundary & Corner Cases)", () => {
	afterEach(() => {
		resetReactHarnessState();
	});

	describe("FA6 Boundaries: Cardinal/Corner Clamping, 0x0 Guard & Boundary Coordinates", () => {
		it("T2-FA6-01: clamps all 4 cardinal edges (N, S, E, W) and 4 corners (NE, NW, SE, SW) strictly within container bounds", async () => {
			const bounds: [[number, number], [number, number]] = [
				[-57.76, -25.32],
				[-57.68, -25.24],
			];
			const makeExtra = (
				id: string,
				name: string,
				coords: [number, number],
			): HydrometryStationSnapshot => ({
				id,
				name,
				river: "paraguay",
				country: "AR",
				agency: "ina_alerta5",
				role: "reference",
				coordinates: coords,
				scaleSystem: "INA_RHN_SAT_ZERO",
				isProxied: false,
				proxySourceStationId: null,
				proxyNote: null,
				reading: {
					levelMeters: 4.5,
					rawValue: 4.5,
					rawUnit: "m",
					dailyDeltaMeters: 0,
					floodStatus: "normal",
					alertMarginMeters: -1,
					alertLevelMeters: 5.5,
					evacuationLevelMeters: 6.5,
					lowWaterLevelMeters: 1.5,
					observedAt: "2026-12-13T19:00:00.000Z",
					fetchedAt: "2026-12-13T19:05:00.000Z",
					timePrecision: "instant",
				},
				syncStatus: "ok",
				lastError: null,
			});

			const extras: HydrometryStationSnapshot[] = [
				makeExtra("edge-n", "EdgeNorth", [-57.72, -25.1]),
				makeExtra("edge-s", "EdgeSouth", [-57.72, -25.5]),
				makeExtra("edge-e", "EdgeEast", [-57.5, -25.28]),
				makeExtra("edge-w", "EdgeWest", [-57.9, -25.28]),
				makeExtra("edge-ne", "EdgeNE", [-57.5, -25.1]),
				makeExtra("edge-nw", "EdgeNW", [-57.9, -25.1]),
				makeExtra("edge-se", "EdgeSE", [-57.5, -25.5]),
				makeExtra("edge-sw", "EdgeSW", [-57.9, -25.5]),
			];

			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse({ extraStations: extras }),
				viewportWidth: 1000,
				viewportHeight: 800,
			});
			const map = app.getLatestMap();
			act(() => {
				map.setTestBounds(bounds, 13.5);
			});

			await waitFor(() => {
				for (const extra of extras) {
					const btn = getEdgeIndicatorButtons(new RegExp(extra.name))[0];
					expect(btn, `Missing edge indicator for ${extra.name}`).toBeDefined();
					const pos = extractInlineOverlayPosition(btn!, 1000, 800);
					expect(pos).not.toBeNull();
					expect(pos!.x).toBeGreaterThanOrEqual(0);
					expect(pos!.x).toBeLessThanOrEqual(1000);
					expect(pos!.y).toBeGreaterThanOrEqual(0);
					expect(pos!.y).toBeLessThanOrEqual(800);
					if (extra.id === "edge-n") expect(pos!.y).toBeLessThan(400);
					if (extra.id === "edge-s") expect(pos!.y).toBeGreaterThan(400);
					if (extra.id === "edge-e") expect(pos!.x).toBeGreaterThan(500);
					if (extra.id === "edge-w") expect(pos!.x).toBeLessThan(500);
				}
			});
		});

		it("T2-FA6-02: guards against 0x0 container dimensions without NaN/Infinity or uncaught exceptions", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
				viewportWidth: 0,
				viewportHeight: 0,
			});

			expect(app.renderResult.container.innerHTML).not.toContain("NaN");
			expect(app.renderResult.container.innerHTML).not.toContain("Infinity");

			app.setViewportSize(1280, 720);
			await waitFor(() => {
				expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			});
		});

		it("T2-FA6-03: handles exact viewport boundary-line station without duplicate marker + edge indicator", async () => {
			const boundarySnapshot = buildSnapshotResponse({
				extraStations: [
					{
						id: "boundary-east",
						name: "BoundaryEast",
						river: "paraguay",
						country: "PY",
						agency: "dmh_py",
						role: "reference",
						coordinates: [-57.68, -25.28],
						scaleSystem: "DMH_ANNP_ZERO",
						isProxied: false,
						proxySourceStationId: null,
						proxyNote: null,
						reading: {
							levelMeters: 5.0,
							rawValue: 5.0,
							rawUnit: "m",
							dailyDeltaMeters: 0,
							floodStatus: "normal",
							alertMarginMeters: 0.5,
							alertLevelMeters: 4.5,
							evacuationLevelMeters: 5.5,
							lowWaterLevelMeters: 1.0,
							observedAt: "2026-12-13T12:00:00.000Z",
							fetchedAt: "2026-12-13T19:05:00.000Z",
							timePrecision: "day",
						},
						syncStatus: "ok",
						lastError: null,
					},
				],
			});

			const app = await mountHydrometryApp({
				snapshot: boundarySnapshot,
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[-57.76, -25.32],
						[-57.68, -25.24],
					],
					13.5,
				);
			});

			await waitFor(() => {
				const geoMatches = map
					.getAllGeoJsonPointFeatures()
					.filter(
						(f) =>
							Math.abs(f.coordinates[0] - -57.68) < 1e-4 &&
							Math.abs(f.coordinates[1] - -25.28) < 1e-4,
					);
				const edgeBtns = getEdgeIndicatorButtons(/BoundaryEast/);
				expect(geoMatches.length + edgeBtns.length).toBe(1);
			});
		});

		it("T2-FA6-04: clamps edge indicators within narrow 360x640 mobile viewport", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
				viewportWidth: 360,
				viewportHeight: 640,
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				const villetaBtn = getEdgeIndicatorButtons(/Villeta/i)[0];
				expect(villetaBtn).toBeDefined();
				const pos = extractInlineOverlayPosition(villetaBtn!, 360, 640);
				expect(pos).not.toBeNull();
				expect(pos!.x).toBeGreaterThanOrEqual(0);
				expect(pos!.x).toBeLessThanOrEqual(360);
				expect(pos!.y).toBeGreaterThanOrEqual(0);
				expect(pos!.y).toBeLessThanOrEqual(640);
			});
		});

		it("T2-FA6-05: handles far-upstream coordinates (-62.5236, -22.3775) with finite clamped coordinates", async () => {
			await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
				viewportWidth: 1280,
				viewportHeight: 720,
			});

			await waitFor(() => {
				const mlpBtn = getEdgeIndicatorButtons(/Misión La Paz/i)[0];
				expect(mlpBtn).toBeDefined();
				const pos = extractInlineOverlayPosition(mlpBtn!, 1280, 720);
				expect(pos).not.toBeNull();
				expect(Number.isFinite(pos!.x)).toBe(true);
				expect(Number.isFinite(pos!.y)).toBe(true);
				expect(pos!.x).toBeLessThan(640);
				expect(pos!.y).toBeLessThan(360);
			});
		});
	});

	describe("FA7 Boundaries: Cold Pending UI, Negative Anomaly, Error Station & 1-Point Trend", () => {
		it("T2-FA7-01: renders cold-start pending snapshot gracefully without NaN m or undefined", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildPendingSnapshot(),
			});

			await waitFor(() => {
				const trendContainer = findUpstreamTrendContainer();
				expect(trendContainer).not.toBeNull();
				const scoped = within(trendContainer!);
				expect(scoped.getAllByText(/Misión La Paz/i).length).toBeGreaterThan(0);
				expect(scoped.getAllByText(/Concepción/i).length).toBeGreaterThan(0);
			});

			const text = app.renderResult.container.textContent ?? "";
			expect(text).not.toContain("NaN");
			expect(text).not.toContain("undefined");
		});

		it("T2-FA7-02: displays negative -0.28 m reading accurately alongside an error station", async () => {
			const modified = buildSnapshotResponse({
				stationOverrides: {
					"ina-villa-guemes": { levelMeters: -0.28, dailyDeltaMeters: -0.15 },
					"dmh-villeta": {
						reading: null,
						syncStatus: "error",
						lastError: "Upstream 503",
					},
				},
			});

			await mountHydrometryApp({ snapshot: modified });

			await waitFor(() => {
				expect(screen.getByText(/-0\.28\s*m/i)).toBeInTheDocument();
				expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			});
		});

		it("T2-FA7-03: renders single-point upstream trend without SVG NaN path attributes", async () => {
			const singlePointSnapshot = buildSnapshotResponse({
				pilcomayoTrendPoints: buildTrendPointsRange(3.4, 3.4, 1),
				pilcomayoFloodRiseOverride: false,
			});

			const app = await mountHydrometryApp({ snapshot: singlePointSnapshot });

			await waitFor(() => {
				expect(screen.getAllByText(/Misión La Paz/i).length).toBeGreaterThan(0);
			});

			const svgs = app.renderResult.container.querySelectorAll("svg");
			for (const svg of svgs) {
				expect(svg.innerHTML).not.toContain("NaN");
			}
		});

		it("T2-FA7-04: renders empty upstream trend points gracefully without crashing", async () => {
			const emptyTrendSnapshot = buildSnapshotResponse({
				pilcomayoTrendPoints: [],
				pilcomayoFloodRiseOverride: false,
			});

			const app = await mountHydrometryApp({ snapshot: emptyTrendSnapshot });

			await waitFor(() => {
				const trendContainer = findUpstreamTrendContainer();
				expect(trendContainer).not.toBeNull();
				expect(
					within(trendContainer!).getAllByText(/Misión La Paz/i).length,
				).toBeGreaterThan(0);
			});
			expect(app.renderResult.container.textContent).not.toContain("NaN");
		});

		it("T2-FA7-05: handles HTTP 500 snapshot failure gracefully without crashing MapView", async () => {
			await mountHydrometryApp({
				snapshot: { status: 500, body: { error: "Internal Server Error" } },
			});

			await waitFor(() => {
				expect(
					screen.getByRole("region", { name: /Mapa de Clorinda/i }),
				).toBeInTheDocument();
				const alertOrStatus =
					screen.queryByRole("alert") ??
					screen.queryAllByRole("status").find((el) =>
						/error|fall[oó]|sin conexi[oó]n|unavailable|no disponible|reintentar/i.test(
							el.textContent ?? "",
						),
					);
				expect(alertOrStatus).toBeDefined();
			});
		});
	});

	describe("FA8 Boundaries: URL Query Search Params & Hidden Drawer Filter Audit", () => {
		it("T2-FA8-04: ignores filter/date URL search parameters and renders all Pilcomayo + Paraguay data", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
				initialUrlPath: "/?river=paraguay&from=2026-12-01&station=dmh-asuncion",
			});

			await waitFor(() => {
				expect(screen.getAllByText(/Misión La Paz/i).length).toBeGreaterThan(0);
				expect(screen.getAllByText(/Concepción/i).length).toBeGreaterThan(0);
				expect(screen.getByText(/Villa Gral\. Güemes/i)).toBeInTheDocument();
				expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			});

			for (const url of app.requestedUrls) {
				expect(url).toBe("/api/hydrometry/snapshot");
			}
		});

		it("T2-FA8-05: station detail Drawer and trend panels expose zero hidden filter or date-range toggles", async () => {
			const app = await mountHydrometryApp({
				snapshot: buildSnapshotResponse(),
			});
			const map = app.getLatestMap();

			act(() => {
				map.setTestBounds(
					[
						[CLORINDA_MAX_BOUNDS[0][0], CLORINDA_MAX_BOUNDS[0][1]],
						[CLORINDA_MAX_BOUNDS[1][0], CLORINDA_MAX_BOUNDS[1][1]],
					],
					CLORINDA_MIN_ZOOM,
				);
			});

			await waitFor(() => {
				expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(
					5,
				);
			});

			act(() => {
				map.triggerClickOnStationFeature("dmh-asuncion");
			});

			const dialog = await screen.findByRole("dialog");
			expect(dialog.querySelectorAll("input, select")).toHaveLength(0);
			expect(
				within(dialog).queryByRole("button", {
					name: /filtrar|filter|histórico|history|rango|range/i,
				}),
			).toBeNull();
		});
	});
});
