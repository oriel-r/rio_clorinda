import "@testing-library/jest-dom/vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { HydrometryMapOverlay } from "@/features/hydrometry";
import {
	HYDROMETRY_CIRCLE_LAYER_ID,
	HYDROMETRY_LAYER_ID,
} from "@/features/hydrometry/hydrometry.layers";
import {
	CLORINDA_CENTER,
	DEFAULT_MAP_CONFIG,
	MapView,
	useMapStore,
} from "@/features/map";
import { createAppQueryClient } from "@/lib/query-client";
import { useThemeStore } from "@/stores/theme.store";
import {
	type HydrometrySnapshotResponse,
	STATION_CATALOG,
} from "../../../shared/api";

const { FakeAttributionControl, FakeMap, mapRegistry } = vi.hoisted(() => {
	interface FakeMapEventHandler {
		(event?: unknown): void;
	}

	const registry: {
		lastInstance: InstanceType<typeof HoistedFakeMap> | null;
		bounds: [number, number, number, number];
		zoom: number;
		bearing: number;
		center: [number, number];
		renderedFeatures: Array<{
			id?: string | number;
			layer: { id: string };
			properties?: Record<string, unknown>;
		}>;
	} = {
		lastInstance: null,
		bounds: [-57.86, -25.4, -57.52, -25.16],
		zoom: 11.5,
		bearing: 0,
		center: [-57.7185, -25.2848],
		renderedFeatures: [],
	};

	class HoistedFakeMap {
		private listeners = new Map<string, Set<FakeMapEventHandler>>();
		private sources = new Map<string, { setData: (data: unknown) => void }>();
		private layers = new Map<string, unknown>();
		private canvas = { style: { cursor: "" } };

		constructor() {
			registry.lastInstance = this;
		}

		on(event: string, handler: FakeMapEventHandler) {
			const set = this.listeners.get(event) ?? new Set();
			set.add(handler);
			this.listeners.set(event, set);
		}

		off(event: string, handler: FakeMapEventHandler) {
			this.listeners.get(event)?.delete(handler);
		}

		emit(event: string, payload?: unknown) {
			for (const handler of this.listeners.get(event) ?? []) {
				handler(payload);
			}
		}

		addControl() {}
		setStyle() {}
		zoomIn() {}
		zoomOut() {}
		resetNorth() {}
		flyTo() {}
		remove() {}

		getZoom() {
			return registry.zoom;
		}

		getBearing() {
			return registry.bearing;
		}

		getCenter() {
			return { lng: registry.center[0], lat: registry.center[1] };
		}

		getBounds() {
			const [west, south, east, north] = registry.bounds;
			return {
				getWest: () => west,
				getSouth: () => south,
				getEast: () => east,
				getNorth: () => north,
			};
		}

		getStyle() {
			return { layers: [] };
		}

		getSource(id: string) {
			return this.sources.get(id);
		}

		addSource(id: string) {
			this.sources.set(id, { setData: vi.fn() });
		}

		removeSource(id: string) {
			this.sources.delete(id);
		}

		getLayer(id: string) {
			return this.layers.get(id);
		}

		addLayer(layer: { id: string }) {
			this.layers.set(layer.id, layer);
		}

		removeLayer(id: string) {
			this.layers.delete(id);
		}

		setLayoutProperty() {}
		setPaintProperty() {}

		queryRenderedFeatures() {
			return registry.renderedFeatures;
		}

		getCanvas() {
			return this.canvas;
		}
	}

	class HoistedAttributionControl {}

	return {
		FakeMap: HoistedFakeMap,
		FakeAttributionControl: HoistedAttributionControl,
		mapRegistry: registry,
	};
});

vi.mock("maplibre-gl", () => ({
	Map: FakeMap,
	AttributionControl: FakeAttributionControl,
}));

vi.mock("@/features/map/pmtiles-protocol", () => ({
	ensurePmtilesProtocol: vi.fn(),
	toPmtilesSourceUrl: (url: string) => `pmtiles://${url}`,
	resetPmtilesProtocolForTests: vi.fn(),
}));

function buildSampleSnapshot(): HydrometrySnapshotResponse {
	const nowIso = "2026-12-13T18:00:00.000Z";
	return {
		generatedAt: nowIso,
		lastSyncAt: nowIso,
		lastSuccessfulSyncAt: nowIso,
		stations: STATION_CATALOG.map((entry) => {
			if (entry.id === "ina-puerto-pilcomayo-sat") {
				return {
					id: entry.id,
					name: entry.name,
					river: entry.river,
					country: entry.country,
					agency: entry.agency,
					role: entry.role,
					coordinates: [...entry.coordinates],
					scaleSystem: entry.scaleSystem,
					isProxied: entry.isProxied,
					proxySourceStationId: entry.proxySourceStationId,
					proxyNote: entry.proxyNote,
					reading: {
						levelMeters: 7.2,
						rawValue: 7.2,
						rawUnit: "m",
						dailyDeltaMeters: 0.18,
						floodStatus: "alert",
						alertMarginMeters: 0.09,
						alertLevelMeters: entry.alertLevelMeters,
						evacuationLevelMeters: entry.evacuationLevelMeters,
						lowWaterLevelMeters: entry.lowWaterLevelMeters,
						observedAt: "2026-12-13T17:00:00.000Z",
						fetchedAt: nowIso,
						timePrecision: "instant",
					},
					syncStatus: "ok",
					lastError: null,
				};
			}

			if (entry.id === "dmh-remanso" || entry.id === "dmh-asuncion") {
				return {
					id: entry.id,
					name: entry.name,
					river: entry.river,
					country: entry.country,
					agency: entry.agency,
					role: entry.role,
					coordinates: [...entry.coordinates],
					scaleSystem: entry.scaleSystem,
					isProxied: entry.isProxied,
					proxySourceStationId: entry.proxySourceStationId,
					proxyNote: entry.proxyNote,
					reading: {
						levelMeters: 3.12,
						rawValue: 312,
						rawUnit: "cm",
						dailyDeltaMeters: 0.04,
						floodStatus: "normal",
						alertMarginMeters: -1.38,
						alertLevelMeters: entry.alertLevelMeters,
						evacuationLevelMeters: entry.evacuationLevelMeters,
						lowWaterLevelMeters: entry.lowWaterLevelMeters,
						observedAt: "2026-12-13T12:00:00.000Z",
						fetchedAt: nowIso,
						timePrecision: "day",
					},
					syncStatus: "ok",
					lastError: null,
				};
			}

			if (entry.id === "dmh-villeta") {
				return {
					id: entry.id,
					name: entry.name,
					river: entry.river,
					country: entry.country,
					agency: entry.agency,
					role: entry.role,
					coordinates: [...entry.coordinates],
					scaleSystem: entry.scaleSystem,
					isProxied: entry.isProxied,
					proxySourceStationId: entry.proxySourceStationId,
					proxyNote: entry.proxyNote,
					reading: {
						levelMeters: 2.95,
						rawValue: 295,
						rawUnit: "cm",
						dailyDeltaMeters: -0.03,
						floodStatus: "normal",
						alertMarginMeters: -2.55,
						alertLevelMeters: entry.alertLevelMeters,
						evacuationLevelMeters: entry.evacuationLevelMeters,
						lowWaterLevelMeters: entry.lowWaterLevelMeters,
						observedAt: "2026-12-13T12:00:00.000Z",
						fetchedAt: nowIso,
						timePrecision: "day",
					},
					syncStatus: "stale",
					lastError: "Timeout temporal al consultar DMH",
				};
			}

			return {
				id: entry.id,
				name: entry.name,
				river: entry.river,
				country: entry.country,
				agency: entry.agency,
				role: entry.role,
				coordinates: [...entry.coordinates],
				scaleSystem: entry.scaleSystem,
				isProxied: entry.isProxied,
				proxySourceStationId: entry.proxySourceStationId,
				proxyNote: entry.proxyNote,
				reading: {
					levelMeters: 3.4,
					rawValue: 3.4,
					rawUnit: "m",
					dailyDeltaMeters: 0.02,
					floodStatus: "normal",
					alertMarginMeters:
						entry.alertLevelMeters !== null
							? Number((3.4 - entry.alertLevelMeters).toFixed(2))
							: null,
					alertLevelMeters: entry.alertLevelMeters,
					evacuationLevelMeters: entry.evacuationLevelMeters,
					lowWaterLevelMeters: entry.lowWaterLevelMeters,
					observedAt: "2026-12-13T16:00:00.000Z",
					fetchedAt: nowIso,
					timePrecision: "instant",
				},
				syncStatus: "ok",
				lastError: null,
			};
		}),
		upstreamTrends: [
			{
				river: "pilcomayo",
				stationId: "ina-mision-la-paz",
				stationName: "Misión La Paz (Upstream Pilcomayo)",
				country: "AR",
				agency: "ina_alerta5",
				coordinates: [-62.523611, -22.3775],
				scaleSystem: "INA_RHN_SAT_ZERO",
				rangeDays: 7,
				latestLevelMeters: 5.15,
				earliestLevelMeters: 3.9,
				deltaMeters: 1.25,
				trendDirection: "rising",
				floodRiseApproaching: true,
				alertLevelMeters: 5.5,
				evacuationLevelMeters: 6.5,
				points: [
					{ observedAt: "2026-12-07T12:00:00.000Z", levelMeters: 3.9 },
					{ observedAt: "2026-12-09T12:00:00.000Z", levelMeters: 4.35 },
					{ observedAt: "2026-12-11T12:00:00.000Z", levelMeters: 4.8 },
					{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 5.15 },
				],
			},
			{
				river: "paraguay",
				stationId: "dmh-concepcion",
				stationName: "Concepción (Upstream Paraguay)",
				country: "PY",
				agency: "dmh_py",
				coordinates: [-57.4439, -23.45766],
				scaleSystem: "DMH_ANNP_ZERO",
				rangeDays: 7,
				latestLevelMeters: 2.8,
				earliestLevelMeters: 2.82,
				deltaMeters: -0.02,
				trendDirection: "steady",
				floodRiseApproaching: false,
				alertLevelMeters: 6.0,
				evacuationLevelMeters: 7.0,
				points: [
					{ observedAt: "2026-12-07T12:00:00.000Z", levelMeters: 2.82 },
					{ observedAt: "2026-12-10T12:00:00.000Z", levelMeters: 2.81 },
					{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 2.8 },
				],
			},
		],
	};
}

function buildColdDbSnapshot(): HydrometrySnapshotResponse {
	return {
		generatedAt: "2026-12-13T18:00:00.000Z",
		lastSyncAt: null,
		lastSuccessfulSyncAt: null,
		stations: STATION_CATALOG.map((entry) => ({
			id: entry.id,
			name: entry.name,
			river: entry.river,
			country: entry.country,
			agency: entry.agency,
			role: entry.role,
			coordinates: [...entry.coordinates],
			scaleSystem: entry.scaleSystem,
			isProxied: entry.isProxied,
			proxySourceStationId: entry.proxySourceStationId,
			proxyNote: entry.proxyNote,
			reading: null,
			syncStatus: "pending",
			lastError: null,
		})),
		upstreamTrends: [
			{
				river: "pilcomayo",
				stationId: "ina-mision-la-paz",
				stationName: "Misión La Paz (Upstream Pilcomayo)",
				country: "AR",
				agency: "ina_alerta5",
				coordinates: [-62.523611, -22.3775],
				scaleSystem: "INA_RHN_SAT_ZERO",
				rangeDays: 7,
				latestLevelMeters: null,
				earliestLevelMeters: null,
				deltaMeters: null,
				trendDirection: null,
				floodRiseApproaching: false,
				alertLevelMeters: 5.5,
				evacuationLevelMeters: 6.5,
				points: [],
			},
			{
				river: "paraguay",
				stationId: "dmh-concepcion",
				stationName: "Concepción (Upstream Paraguay)",
				country: "PY",
				agency: "dmh_py",
				coordinates: [-57.4439, -23.45766],
				scaleSystem: "DMH_ANNP_ZERO",
				rangeDays: 7,
				latestLevelMeters: null,
				earliestLevelMeters: null,
				deltaMeters: null,
				trendDirection: null,
				floodRiseApproaching: false,
				alertLevelMeters: 6.0,
				evacuationLevelMeters: 7.0,
				points: [],
			},
		],
	};
}

function renderWithMapConfig(pmtilesUrl: string | null) {
	const queryClient = createAppQueryClient({
		queries: {
			retry: false,
		},
	});
	return render(
		<QueryClientProvider client={queryClient}>
			{pmtilesUrl ? (
				<main className="relative h-dvh w-full overflow-hidden bg-background text-foreground">
					<h1 className="sr-only">
						Monitoreo hidrométrico de Clorinda y ríos Pilcomayo y Paraguay
					</h1>
					<MapView
						config={{
							...DEFAULT_MAP_CONFIG,
							pmtilesUrl,
						}}
					/>
					<HydrometryMapOverlay />
				</main>
			) : (
				<App />
			)}
		</QueryClientProvider>,
	);
}

describe("HydrometryMapOverlay & App integration", () => {
	let fetchMock: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		mapRegistry.lastInstance = null;
		mapRegistry.bounds = [-57.86, -25.4, -57.52, -25.16];
		mapRegistry.zoom = 11.5;
		mapRegistry.bearing = 0;
		mapRegistry.center = [...CLORINDA_CENTER];
		mapRegistry.renderedFeatures = [];

		class MockResizeObserver {
			observe() {}
			disconnect() {}
			unobserve() {}
		}
		vi.stubGlobal("ResizeObserver", MockResizeObserver);

		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
			width: 1024,
			height: 768,
			top: 0,
			left: 0,
			right: 1024,
			bottom: 768,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});

		const snapshot = buildSampleSnapshot();
		fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify(snapshot), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);
		vi.stubGlobal("fetch", fetchMock);
	});

	afterEach(() => {
		useMapStore.getState().reset();
		useThemeStore.setState({ theme: "system" });
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("renders in-bounds station markers, perimeter edge indicators, and switches cleanly on map pan/zoom", async () => {
		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		await waitFor(() => {
			expect(
				screen.getByTestId("station-marker-ina-puerto-pilcomayo-sat"),
			).toBeInTheDocument();
		});

		// R4 check: snapshot fetched with zero query parameters
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/hydrometry/snapshot");

		// Custom GeoJSON layer registered in useMapStore
		expect(useMapStore.getState().layers[HYDROMETRY_LAYER_ID]).toBeDefined();

		// 5 stations inside CLORINDA_MAX_BOUNDS render as in-bounds markers
		const remansoMarker = screen.getByTestId("station-marker-dmh-remanso");
		expect(remansoMarker).toHaveAttribute("data-proxied", "true");
		expect(remansoMarker).toHaveTextContent("Correlación Asunción");
		expect(remansoMarker.style.left).toMatch(/px$/);
		expect(remansoMarker.style.top).toMatch(/px$/);

		// 5 outer stations render as edge indicators with inline positioning directly on the <button>
		const villetaEdge = screen.getByTestId("edge-indicator-dmh-villeta");
		expect(villetaEdge.tagName).toBe("BUTTON");
		expect(villetaEdge.style.left).toMatch(/px$/);
		expect(villetaEdge.style.top).toMatch(/px$/);
		expect(villetaEdge.style.transform).toContain("translate(");
		expect(villetaEdge.style.left).not.toContain("NaN");
		expect(villetaEdge.style.top).not.toContain("NaN");

		// Simulate MapLibre zoom/pan into tight Clorinda center so Puente Remanso moves off-screen
		act(() => {
			mapRegistry.zoom = 13.5;
			mapRegistry.bounds = [-57.75, -25.31, -57.68, -25.26];
			mapRegistry.lastInstance?.emit("move");
		});

		await waitFor(() => {
			expect(
				screen.queryByTestId("station-marker-dmh-remanso"),
			).not.toBeInTheDocument();
		});
		const remansoEdge = screen.getByTestId("edge-indicator-dmh-remanso");
		expect(remansoEdge).toBeInTheDocument();
		expect(remansoEdge).toHaveAttribute("data-proxied", "true");
		expect(remansoEdge).toHaveTextContent("Correlación Asunción");
		expect(remansoEdge.getAttribute("aria-label")).toContain(
			"referencia correlacionada con Asunción",
		);
		expect(remansoEdge.className).toContain("border-dashed");
	});

	it("opens StationDetailDrawer via marker click or MapLibre canvas click and shows Remanso proxyNote and stale error", async () => {
		const user = userEvent.setup();
		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const remansoMarker = await screen.findByTestId(
			"station-marker-dmh-remanso",
		);
		await user.click(remansoMarker);

		const dialog = await screen.findByRole("dialog");
		expect(
			within(dialog).getByText("Puente Remanso (Correlated via Asunción)"),
		).toBeInTheDocument();
		expect(within(dialog).getByText("3.12 m")).toBeInTheDocument();
		expect(within(dialog).getByText("312 cm")).toBeInTheDocument();
		expect(within(dialog).getByText(/DMH_ANNP_ZERO/)).toBeInTheDocument();
		expect(within(dialog).getByText("1.00 m")).toBeInTheDocument();
		expect(within(dialog).getByText("4.50 m")).toBeInTheDocument();
		expect(within(dialog).getByText("5.50 m")).toBeInTheDocument();

		const proxyNoteParagraph = within(dialog).getByText(
			/No independent public hydrometric gauge exists at Puente Remanso/,
		);
		expect(proxyNoteParagraph).toHaveAttribute("lang", "en");

		await user.click(
			within(dialog).getByRole("button", {
				name: "Cerrar detalle de estación",
			}),
		);
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});

		// Verify MapLibre canvas click syncs selectedFeature -> StationDetailDrawer (showing stale lastError)
		act(() => {
			mapRegistry.lastInstance?.emit("style.load");
			mapRegistry.renderedFeatures = [
				{
					id: "dmh-villeta",
					layer: { id: HYDROMETRY_CIRCLE_LAYER_ID },
					properties: { stationId: "dmh-villeta" },
				},
			];
			mapRegistry.lastInstance?.emit("click", {
				point: { x: 100, y: 100 },
				lngLat: { lng: -57.570908, lat: -25.513139 },
			});
		});

		const villetaDialog = await screen.findByRole("dialog");
		expect(within(villetaDialog).getByText("Villeta")).toBeInTheDocument();
		expect(within(villetaDialog).getByText("Desactualizado")).toBeInTheDocument();
		expect(
			within(villetaDialog).getByText("Timeout temporal al consultar DMH"),
		).toBeInTheDocument();

		await user.click(
			within(villetaDialog).getByRole("button", {
				name: "Cerrar detalle de estación",
			}),
		);
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});

		// Verify meter-native raw readings disambiguate Valor original without duplicating "X.XX m"
		await user.click(
			await screen.findByTestId("station-marker-ina-puerto-pilcomayo-sat"),
		);
		const pilcomayoDialog = await screen.findByRole("dialog");
		expect(within(pilcomayoDialog).getByText(/7\.20\s*m/i)).toBeInTheDocument();
		expect(
			within(pilcomayoDialog).getByText("7.20 (en metros)"),
		).toBeInTheDocument();
	});

	it("displays 1-week upstream trend information (<= 1 per river), flood-rise warning, sparklines, and zero R4 filter controls", async () => {
		const user = userEvent.setup();
		const { container } = renderWithMapConfig(null);

		const aside = await screen.findByRole("complementary", {
			name: "Tendencia aguas arriba (7 días)",
		});

		const listItems = await within(aside).findAllByRole("listitem");
		expect(listItems).toHaveLength(2);
		expect(
			within(aside).getByText("Misión La Paz (Upstream Pilcomayo)"),
		).toBeInTheDocument();
		expect(
			within(aside).getByText("Concepción (Upstream Paraguay)"),
		).toBeInTheDocument();
		expect(within(aside).getByText("Δ 7d: +1.25 m")).toBeInTheDocument();
		expect(within(aside).getByText("En ascenso")).toBeInTheDocument();
		expect(
			within(aside).getByText("Crecida aproximándose"),
		).toBeInTheDocument();

		const sparklines = within(aside).getAllByRole("img");
		expect(sparklines).toHaveLength(2);

		// R4 exclusion: strictly zero filter inputs, searchboxes, comboboxes, or date pickers
		expect(screen.queryByRole("searchbox")).toBeNull();
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(container.querySelectorAll("input, select").length).toBe(0);

		// Clicking upstream trend card opens its StationDetailDrawer
		await user.click(screen.getByTestId("upstream-trend-card-pilcomayo"));
		const dialog = await screen.findByRole("dialog");
		expect(
			within(dialog).getByText("Misión La Paz (Upstream Pilcomayo)"),
		).toBeInTheDocument();
		await user.click(
			within(dialog).getByRole("button", {
				name: "Cerrar detalle de estación",
			}),
		);
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});

		// Clicking an edge indicator opens its StationDetailDrawer
		await user.click(screen.getByTestId("edge-indicator-ina-formosa-sat"));
		const formosaDialog = await screen.findByRole("dialog");
		expect(
			within(formosaDialog).getByText("Puerto Formosa"),
		).toBeInTheDocument();
		await user.click(
			within(formosaDialog).getByRole("button", {
				name: "Cerrar detalle de estación",
			}),
		);

		// Mobile collapse toggle collapses and expands upstream trend panel
		const toggleButton = within(aside).getByRole("button", {
			name: "Contraer panel de tendencia aguas arriba",
		});
		expect(toggleButton).toHaveAttribute("aria-expanded", "true");
		await user.click(toggleButton);
		expect(toggleButton).toHaveAttribute("aria-expanded", "false");
		expect(
			within(aside).queryByTestId("upstream-trend-card-pilcomayo"),
		).not.toBeInTheDocument();
	});

	it("renders 1-point and flat sparklines without NaN and supports window resize fallback", async () => {
		vi.stubGlobal("ResizeObserver", undefined);
		const snapshot = buildSampleSnapshot();
		snapshot.upstreamTrends[0].points = [
			{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 4.5 },
		];
		snapshot.upstreamTrends[1].points = [
			{ observedAt: "2026-12-10T12:00:00.000Z", levelMeters: 2.8 },
			{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 2.8 },
		];
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify(snapshot), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);

		renderWithMapConfig(null);

		const aside = await screen.findByRole("complementary", {
			name: "Tendencia aguas arriba (7 días)",
		});
		expect(
			await within(aside).findByText(
				"1 lectura registrada en los últimos 7 días",
			),
		).toBeInTheDocument();
		const polylines = aside.querySelectorAll("polyline");
		expect(polylines).toHaveLength(1);
		expect(polylines[0]?.getAttribute("points")).not.toContain("NaN");

		act(() => {
			window.dispatchEvent(new Event("resize"));
		});
		expect(useMapStore.getState().containerSize).toEqual({
			width: 1024,
			height: 768,
		});
	});

	it("handles cold-DB pending state and fetch errors gracefully without blocking map rendering", async () => {
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify(buildColdDbSnapshot()), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);

		const user = userEvent.setup();
		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const aside = await screen.findByRole("complementary", {
			name: "Tendencia aguas arriba (7 días)",
		});
		expect(
			await within(aside).findAllByText("Sin serie de 7 días disponible"),
		).toHaveLength(2);

		const asuncionMarker = await screen.findByTestId(
			"station-marker-dmh-asuncion",
		);
		expect(asuncionMarker).toHaveTextContent("S/D");
		await user.click(asuncionMarker);

		const dialog = await screen.findByRole("dialog");
		expect(
			within(dialog).getByText(/Sin lectura disponible aún/),
		).toBeInTheDocument();
		await user.click(
			within(dialog).getByRole("button", {
				name: "Cerrar detalle de estación",
			}),
		);

		// Also verify fetch failure state shows alert without crashing map region
		fetchMock.mockRejectedValueOnce(new Error("Fallo de red"));
		renderWithMapConfig(null);
		expect(await screen.findByRole("alert")).toHaveTextContent("Fallo de red");
		expect(
			screen.getAllByRole("region", {
				name: "Mapa de Clorinda y zona aledaña",
			}).length,
		).toBeGreaterThan(0);
	});

	it("keeps edge indicators clear of measured UpstreamTrendPanel HUD bounds and bounds horizontal indicator widths", async () => {
		mapRegistry.zoom = 13.5;
		mapRegistry.bounds = [-57.75, -25.31, -57.68, -25.26];

		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				if (this.tagName === "ASIDE") {
					return {
						width: 320,
						height: 356,
						top: 12,
						left: 12,
						right: 332,
						bottom: 368,
						x: 12,
						y: 12,
						toJSON: () => ({}),
					};
				}
				return {
					width: 1024,
					height: 768,
					top: 0,
					left: 0,
					right: 1024,
					bottom: 768,
					x: 0,
					y: 0,
					toJSON: () => ({}),
				};
			},
		);

		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const edgeGroup = await screen.findByRole("group", {
			name: "Indicadores de estaciones fuera del mapa",
		});
		const buttons = within(edgeGroup).getAllByRole("button");
		expect(buttons.length).toBeGreaterThan(0);

		for (const button of buttons) {
			const x = Number.parseFloat(button.style.left);
			const y = Number.parseFloat(button.style.top);
			expect(Number.isFinite(x)).toBe(true);
			expect(Number.isFinite(y)).toBe(true);
			expect(button.style.transform).toContain("translate(");

			const edge = button.getAttribute("data-edge");
			if (edge === "top" || edge === "bottom") {
				expect(button.className).toContain("max-w-36");
				expect(x + 72).toBeLessThanOrEqual(944);
			}

			// Verify none of the edge indicators sit inside measured HUD [12, 332] x [12, 368]
			const insideHud = x >= 12 && x <= 332 && y >= 12 && y <= 368;
			expect(insideHud).toBe(false);
		}
	});
});
