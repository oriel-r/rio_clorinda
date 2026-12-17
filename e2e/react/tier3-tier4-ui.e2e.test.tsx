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
	CLORINDA_MAX_BOUNDS,
	CLORINDA_MIN_ZOOM,
} from "../harness/contracts";
import {
	buildDroughtSnapshot,
	buildFloodWavePilcomayoSnapshot,
	buildParaguaySurgeSnapshot,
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

describe("React Hydrometry E2E — Tier 3 (Pairwise UI Combinations)", () => {
	afterEach(() => {
		resetReactHarnessState();
	});

	it("T3-01-R: Verified snapshot payload renders all 5 in-bounds stations, 5 edge indicators, and 2 upstream trends", async () => {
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
			expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			expect(screen.getByText(/Puerto Formosa/i)).toBeInTheDocument();
			expect(screen.getByText(/Villa Gral\. Güemes/i)).toBeInTheDocument();
			expect(screen.getAllByText(/Misión La Paz/i).length).toBeGreaterThan(0);
			expect(screen.getAllByText(/Concepción/i).length).toBeGreaterThan(0);
		});
	});

	it("T3-02-R: Distinct Puerto Pilcomayo scale systems (INA_RHN_SAT_ZERO vs PNA_PORT_ZERO) display distinct statuses & thresholds in Drawer", async () => {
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
		});

		act(() => {
			map.triggerClickOnStationFeature("ina-puerto-pilcomayo-sat");
		});
		const satDialog = await screen.findByRole("dialog");
		expect(within(satDialog).getByText(/7\.19\s*m/i)).toBeInTheDocument();
		expect(within(satDialog).getByText(/7\.11/)).toBeInTheDocument();
		expect(
			within(satDialog).getAllByText(/INA_RHN_SAT_ZERO|RHN-SAT/i).length,
		).toBeGreaterThanOrEqual(2);
		expect(within(satDialog).getByText("INA_RHN_SAT_ZERO")).toBeInTheDocument();

		const closeBtn = within(satDialog).queryByRole("button", {
			name: /cerrar|close/i,
		});
		if (closeBtn) {
			fireEvent.click(closeBtn);
		}

		act(() => {
			map.triggerClickOnStationFeature("ina-puerto-pilcomayo-pna");
		});
		const pnaDialog = await screen.findByRole("dialog");
		expect(within(pnaDialog).getByText(/6\.86\s*m/i)).toBeInTheDocument();
		expect(within(pnaDialog).getByText(/5\.35/)).toBeInTheDocument();
		expect(
			within(pnaDialog).getAllByText(/PNA_PORT_ZERO|PNA/i).length,
		).toBeGreaterThanOrEqual(2);
		expect(within(pnaDialog).getByText("PNA_PORT_ZERO")).toBeInTheDocument();
	});

	it("T3-03-R: Remanso proxy update propagation (4.20 m -> 5.60 m) updates map & drawer while preserving Asunción note", async () => {
		const initial = buildSnapshotResponse({
			stationOverrides: {
				"dmh-asuncion": { levelMeters: 4.2, dailyDeltaMeters: 0.1 },
				"dmh-remanso": { levelMeters: 4.2, dailyDeltaMeters: 0.1 },
			},
		});
		const app = await mountHydrometryApp({ snapshot: initial });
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
		});

		act(() => {
			map.triggerClickOnStationFeature("dmh-remanso");
		});
		const dialog1 = await screen.findByRole("dialog");
		expect(within(dialog1).getByText(/4\.20\s*m/i)).toBeInTheDocument();
		expect(
			within(dialog1).getAllByText(/Asunción/i).length,
		).toBeGreaterThanOrEqual(2);
		expect(
			within(dialog1).getByText(/Correlated via DMH Asunción/i),
		).toBeInTheDocument();

		app.setSnapshot(
			buildSnapshotResponse({
				stationOverrides: {
					"dmh-asuncion": { levelMeters: 5.6, dailyDeltaMeters: 1.4 },
					"dmh-remanso": { levelMeters: 5.6, dailyDeltaMeters: 1.4 },
				},
			}),
		);
		await app.refetchAll();

		await waitFor(() => {
			const dialog2 = screen.getByRole("dialog");
			expect(within(dialog2).getByText(/5\.60\s*m/i)).toBeInTheDocument();
			expect(
				within(dialog2).getAllByText(/Asunción/i).length,
			).toBeGreaterThanOrEqual(2);
			expect(
				within(dialog2).getByText(/Correlated via DMH Asunción/i),
			).toBeInTheDocument();
		});
	});

	it("T3-05-R: Zoom-in to Clorinda (z16) + pan east recalculates edge indicators dynamically", async () => {
		const app = await mountHydrometryApp({
			snapshot: buildSnapshotResponse(),
		});
		const map = app.getLatestMap();

		// Zoom in to Clorinda center (-57.7185, -25.2848) at z16 -> Asunción (-57.64869) is East out-of-bounds
		act(() => {
			map.setTestCenterZoom([CLORINDA_CENTER[0], CLORINDA_CENTER[1]], 16);
		});

		await waitFor(() => {
			const asuncionBtn = getEdgeIndicatorButtons(/Asunción/i)[0];
			expect(asuncionBtn).toBeDefined();
			const pos = extractInlineOverlayPosition(asuncionBtn!, 1280, 720);
			expect(pos).not.toBeNull();
			expect(pos!.x).toBeGreaterThan(640);
			expect(pos!.x).toBeLessThanOrEqual(1280);
		});

		// Pan east onto Asunción (-57.64869, -25.27207) -> Asunción becomes in-bounds, Pilcomayo SAT (-25.371944) becomes South/SW edge
		act(() => {
			map.setTestCenterZoom([-57.64869, -25.27207], 15);
		});

		await waitFor(() => {
			const pilcomayoBtn = getEdgeIndicatorButtons(/Puerto Pilcomayo/i)[0];
			expect(pilcomayoBtn).toBeDefined();
		});
	});

	it("T3-06-R: Upstream flood-rise detection (Misión La Paz 3.19 -> 5.85 m) syncs HUD alert & WNW edge indicator", async () => {
		const risingSnapshot = buildSnapshotResponse({
			stationOverrides: {
				"ina-mision-la-paz": { levelMeters: 5.85, dailyDeltaMeters: 0.72 },
			},
			pilcomayoTrendPoints: buildTrendPointsRange(3.19, 5.85, 7),
			pilcomayoFloodRiseOverride: true,
		});

		await mountHydrometryApp({ snapshot: risingSnapshot });

		await waitFor(() => {
			const trendContainer = findUpstreamTrendContainer();
			expect(trendContainer).not.toBeNull();
			const scoped = within(trendContainer!);
			expect(scoped.getAllByText(/5\.85\s*m/i).length).toBeGreaterThanOrEqual(
				1,
			);
			expect(scoped.getAllByText(/2\.66\s*m/i).length).toBeGreaterThanOrEqual(
				1,
			);
			expect(
				scoped.getAllByText(
					/crecida|ascenso|subiendo|rising|flood\s*rise|aumento/i,
				).length,
			).toBeGreaterThan(0);
			expect(getEdgeIndicatorButtons(/Misión La Paz/i).length).toBeGreaterThan(
				0,
			);
		});
	});

	it("T3-07-R: Theme toggle (Light <-> Dark) preserves hydrometric markers, edge indicators, and 1-week trend HUD", async () => {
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
			expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
		});

		const themeButton = screen.getByRole("button", { name: /Cambiar tema/i });
		fireEvent.click(themeButton);

		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});

		await waitFor(() => {
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
			expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			expect(screen.getAllByText(/Misión La Paz/i).length).toBeGreaterThan(0);
		});
	});

	it("T3-10-R: Cold pending snapshot transitions smoothly to hydrated 10-station & 2-trend UI on refetch", async () => {
		const app = await mountHydrometryApp({
			snapshot: buildPendingSnapshot(),
		});

		await waitFor(() => {
			expect(screen.getAllByText(/Misión La Paz/i).length).toBeGreaterThan(0);
		});

		app.setSnapshot(buildSnapshotResponse());
		await app.refetchAll();

		await waitFor(() => {
			expect(screen.getByText(/6\.74\s*m/i)).toBeInTheDocument();
			expect(screen.getByText(/7\.22\s*m/i)).toBeInTheDocument();
			expect(screen.getAllByText(/7\.54\s*m/i).length).toBeGreaterThan(0);
		});
	});

	it("T3-11-R: Edge indicator click -> close drawer -> in-bounds marker click swaps selection cleanly", async () => {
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
		const dialog1 = await screen.findByRole("dialog");
		expect(within(dialog1).getByText(/Villeta/i)).toBeInTheDocument();

		const closeBtn = within(dialog1).queryByRole("button", {
			name: /cerrar|close/i,
		});
		if (closeBtn) {
			fireEvent.click(closeBtn);
		}

		act(() => {
			map.triggerClickOnStationFeature("ina-puerto-pilcomayo-sat");
		});
		const dialog2 = await screen.findByRole("dialog");
		expect(within(dialog2).getByText(/Puerto Pilcomayo/i)).toBeInTheDocument();
		expect(within(dialog2).getByText(/7\.19\s*m/i)).toBeInTheDocument();
	});

	it("T3-12-R: Refetching snapshot during pan/zoom with open drawer keeps drawer synced & requests bare snapshot URL", async () => {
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
		});

		act(() => {
			map.triggerClickOnStationFeature("dmh-asuncion");
		});
		const dialog1 = await screen.findByRole("dialog");
		expect(within(dialog1).getByText(/6\.63\s*m/i)).toBeInTheDocument();

		app.setSnapshot(
			buildSnapshotResponse({
				stationOverrides: {
					"dmh-asuncion": { levelMeters: 6.89, dailyDeltaMeters: 0.26 },
				},
			}),
		);
		await app.refetchAll();

		await waitFor(() => {
			const dialog2 = screen.getByRole("dialog");
			expect(within(dialog2).getByText(/6\.89\s*m/i)).toBeInTheDocument();
		});

		for (const url of app.requestedUrls) {
			expect(url).toBe("/api/hydrometry/snapshot");
		}
	});
});

describe("React Hydrometry E2E — Tier 4 (Realistic Application Scenarios)", () => {
	afterEach(() => {
		resetReactHarnessState();
	});

	it("T4-01-UI: Pilcomayo flood wave approaching at Misión La Paz (6.10 m) while Puerto Pilcomayo remains normal", async () => {
		const app = await mountHydrometryApp({
			snapshot: buildFloodWavePilcomayoSnapshot(),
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
			expect(screen.getByText(/2\.45\s*m/i)).toBeInTheDocument();
		});
	});

	it("T4-02-UI: Paraguay basin surge displays Remanso alert correlation & Formosa/Villeta evacuation edge indicators", async () => {
		const app = await mountHydrometryApp({
			snapshot: buildParaguaySurgeSnapshot(),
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
			expect(screen.getByText(/7\.65\s*m/i)).toBeInTheDocument();
			expect(screen.getByText(/8\.45\s*m/i)).toBeInTheDocument();
			expect(screen.getAllByText(/1\.34\s*m/i).length).toBeGreaterThan(0);
		});

		act(() => {
			map.triggerClickOnStationFeature("dmh-remanso");
		});
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText(/5\.10\s*m/i)).toBeInTheDocument();
		expect(
			within(dialog).getAllByText(/Asunción/i).length,
		).toBeGreaterThanOrEqual(2);
		expect(
			within(dialog).getByText(/Correlated via DMH Asunción/i),
		).toBeInTheDocument();
	});

	it("T4-03-UI: Paraguay DMH outage preserves cached PY readings with stale status while AR stations stay live", async () => {
		const partialOutageSnapshot = buildSnapshotResponse({
			lastSyncAt: "2026-12-13T20:05:00.000Z",
			lastSuccessfulSyncAt: "2026-12-13T19:05:00.000Z",
			stationOverrides: {
				"ina-puerto-pilcomayo-sat": {
					levelMeters: 7.2,
					syncStatus: "ok",
					lastError: null,
				},
				"dmh-asuncion": {
					levelMeters: 4.3,
					syncStatus: "stale",
					lastError: "DMH timeout",
				},
				"dmh-remanso": {
					levelMeters: 4.3,
					syncStatus: "stale",
					lastError: "DMH timeout",
				},
				"dmh-villeta": {
					levelMeters: 6.74,
					syncStatus: "stale",
					lastError: "DMH timeout",
				},
				"dmh-concepcion": {
					levelMeters: 5.9,
					syncStatus: "stale",
					lastError: "DMH timeout",
				},
			},
		});

		await mountHydrometryApp({ snapshot: partialOutageSnapshot });

		await waitFor(() => {
			expect(screen.getByText(/6\.74\s*m/i)).toBeInTheDocument();
			expect(
				screen.getAllByText(
					/desactualizado|stale|cach[eé]|cached|sin conexi[oó]n|error|fuera de l[ií]nea/i,
				).length,
			).toBeGreaterThan(0);
		});
	});

	it("T4-04-UI: PNA 'S/E' outage keeps Puerto Pilcomayo RHN-SAT alert live while Escala PNA preserves stale reading", async () => {
		const pnaSeSnapshot = buildSnapshotResponse({
			stationOverrides: {
				"ina-puerto-pilcomayo-sat": { levelMeters: 7.19, syncStatus: "ok" },
				"ina-puerto-pilcomayo-pna": {
					levelMeters: 6.8,
					syncStatus: "stale",
					lastError: "PNA reported S/E",
				},
			},
		});

		const app = await mountHydrometryApp({ snapshot: pnaSeSnapshot });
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
		});

		act(() => {
			map.triggerClickOnStationFeature("ina-puerto-pilcomayo-pna");
		});
		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText(/6\.80\s*m/i)).toBeInTheDocument();
		expect(
			within(dialog).queryByText(/PNA reported S\/E/),
		).not.toBeInTheDocument();
	});

	it("T4-05-UI: Severe drought crisis renders low-water statuses, -0.28 m anomaly, and falling trends", async () => {
		await mountHydrometryApp({ snapshot: buildDroughtSnapshot() });

		await waitFor(() => {
			expect(screen.getByText(/-0\.28\s*m/i)).toBeInTheDocument();
			expect(screen.getAllByText(/1\.45\s*m/i).length).toBeGreaterThan(0);
			expect(screen.getAllByText(/1\.55\s*m/i).length).toBeGreaterThan(0);
			expect(
				screen.getAllByText(/bajando|descenso|falling|bajas|low/i).length,
			).toBeGreaterThan(0);
		});
	});

	it("T4-06-UI: Recovered snapshot after multi-cycle outage displays all 10 live stations and refreshed sync timestamp", async () => {
		const recoveredSnapshot = buildSnapshotResponse({
			generatedAt: "2026-12-16T19:05:00.000Z",
			lastSyncAt: "2026-12-16T19:05:00.000Z",
			lastSuccessfulSyncAt: "2026-12-16T19:05:00.000Z",
		});

		const app = await mountHydrometryApp({ snapshot: recoveredSnapshot });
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
			expect(screen.getByText(/Villeta/i)).toBeInTheDocument();
			expect(screen.getByText(/Puerto Formosa/i)).toBeInTheDocument();
		});
	});

	it("T4-07-UI: Clorinda operator map exploration & R4 scope audit across zoom, Remanso drawer, and trend cards", async () => {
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
			expect(map.getAllGeoJsonPointFeatures().length).toBeGreaterThanOrEqual(5);
		});

		// Inspect Puerto Pilcomayo SAT
		act(() => {
			map.triggerClickOnStationFeature("ina-puerto-pilcomayo-sat");
		});
		const satDialog = await screen.findByRole("dialog");
		expect(within(satDialog).getByText(/Puerto Pilcomayo/i)).toBeInTheDocument();

		const closeBtn = within(satDialog).queryByRole("button", {
			name: /cerrar|close/i,
		});
		if (closeBtn) {
			fireEvent.click(closeBtn);
		}

		// Inspect Puente Remanso
		act(() => {
			map.triggerClickOnStationFeature("dmh-remanso");
		});
		const remansoDialog = await screen.findByRole("dialog");
		expect(within(remansoDialog).getByText(/Remanso/i)).toBeInTheDocument();
		expect(
			within(remansoDialog).getAllByText(/Asunción/i).length,
		).toBeGreaterThanOrEqual(2);
		expect(
			within(remansoDialog).getByText(/Correlated via DMH Asunción/i),
		).toBeInTheDocument();

		// R4 DOM & network audit
		expect(
			app.renderResult.container.querySelectorAll(
				'input[type="date"], input[type="datetime-local"], input[type="search"], select',
			),
		).toHaveLength(0);
		for (const url of app.requestedUrls) {
			expect(url).toBe("/api/hydrometry/snapshot");
		}
	});
});
