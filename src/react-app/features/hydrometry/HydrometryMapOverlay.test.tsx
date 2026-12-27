import "@testing-library/jest-dom/vitest";
import { useMarkerPlacementStore } from "@/features/markers";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import {
	HydrometryMapOverlay,
	StationDetailDrawer,
	RiverLevelsPanel,
} from "@/features/hydrometry";
import {
	HYDROMETRY_CIRCLE_LAYER_ID,
	HYDROMETRY_LAYER_ID,
} from "@/features/hydrometry/hydrometry.layers";
import {
	CLORINDA_CENTER,
	DEFAULT_MAP_CONFIG,
	MapView,
	useMapLayerVisibilityStore,
	useMapStore,
} from "@/features/map";
import { createAppQueryClient } from "@/lib/query-client";
import { useDesktopSidebarStore } from "@/stores/desktop-sidebar.store";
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

const SAMPLE_REFERENCE_LEVELS: HydrometrySnapshotResponse["referenceLevels"] = [
	{
		id: "puerto-pilcomayo-pna-1983",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "1983",
		levelMeters: 9.22,
		peakObservedAt: "1983-05-30T15:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
	{
		id: "puerto-pilcomayo-pna-1992",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "1992",
		levelMeters: 8.8,
		peakObservedAt: "1992-06-06T15:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
	{
		id: "puerto-pilcomayo-pna-2014",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "2014",
		levelMeters: 7.85,
		peakObservedAt: "2014-07-12T07:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
	{
		id: "puerto-pilcomayo-pna-2019",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "2019",
		levelMeters: 8.03,
		peakObservedAt: "2019-05-29T03:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
	{
		id: "puerto-pilcomayo-pna-defensa",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "Altura de la defensa",
		levelMeters: 10.4,
		peakObservedAt: null,
		source: "Defensa costera de Clorinda (escala PNA)",
	},
];

function buildSampleSnapshot(): HydrometrySnapshotResponse {
	const nowIso = "2026-12-13T18:00:00.000Z";
	return {
		generatedAt: nowIso,
		lastSyncAt: nowIso,
		lastSuccessfulSyncAt: nowIso,
		referenceLevels: SAMPLE_REFERENCE_LEVELS,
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

			if (entry.id === "dmh-asuncion") {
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
		referenceLevels: [],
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
		useMarkerPlacementStore.setState({ isPlacing: false });
		useDesktopSidebarStore.getState().reset();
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
		const weatherSnapshot = {
			generatedAt: "2026-12-13T16:00:00.000Z",
			lastSyncAt: "2026-12-13T16:00:00.000Z",
			lastSuccessfulSyncAt: "2026-12-13T16:00:00.000Z",
			cities: [
				{
					id: "clorinda",
					name: "Clorinda",
					country: "AR",
					coordinates: [-57.7185, -25.2848],
					current: {
						temperatureC: 28.4,
						apparentTemperatureC: 31,
						relativeHumidityPct: 72,
						weatherCode: 2,
						windSpeedKmh: 10,
						windGustsKmh: 22,
						precipitationNowMm: 0,
						observedAt: "2026-12-13T16:00:00.000Z",
					},
					rainfall: {
						fallen24hMm: 4.2,
						fallen24hSource: "open_meteo",
						fallen24hStationName: null,
						fallen24hObservedAt: null,
						forecastTodayMm: 8,
						forecastTodayProbabilityPct: 50,
						forecastTomorrowMm: 2,
						forecastTomorrowProbabilityPct: 20,
					},
					dailyForecast: [
						{
							date: "2026-12-13",
							weatherCode: 2,
							tempMinC: 21,
							tempMaxC: 31,
							precipitationMm: 8,
							precipitationProbabilityPct: 50,
							windGustsMaxKmh: 28,
						},
					],
					alerts: [],
					syncStatus: "ok",
					lastError: null,
					fetchedAt: "2026-12-13T16:00:00.000Z",
				},
				{
					id: "asuncion",
					name: "Asunción",
					country: "PY",
					coordinates: [-57.5759, -25.2637],
					current: {
						temperatureC: 27.2,
						apparentTemperatureC: 29,
						relativeHumidityPct: 70,
						weatherCode: 1,
						windSpeedKmh: 8,
						windGustsKmh: 18,
						precipitationNowMm: 0,
						observedAt: "2026-12-13T16:00:00.000Z",
					},
					rainfall: {
						fallen24hMm: 1.5,
						fallen24hSource: "dmh_py",
						fallen24hStationName: "CMN",
						fallen24hObservedAt: "2026-12-13T15:50:00.000Z",
						forecastTodayMm: 0,
						forecastTodayProbabilityPct: 10,
						forecastTomorrowMm: 0,
						forecastTomorrowProbabilityPct: 5,
					},
					dailyForecast: [
						{
							date: "2026-12-13",
							weatherCode: 1,
							tempMinC: 20,
							tempMaxC: 30,
							precipitationMm: 0,
							precipitationProbabilityPct: 10,
							windGustsMaxKmh: 20,
						},
					],
					alerts: [],
					syncStatus: "ok",
					lastError: null,
					fetchedAt: "2026-12-13T16:00:00.000Z",
				},
			],
		};
		fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes("/api/weather/snapshot")) {
				return new Response(JSON.stringify(weatherSnapshot), {
					status: 200,
					headers: { "Content-Type": "application/json" },
				});
			}
			if (url.includes("/api/sentinel/snapshot")) {
				return new Response(
					JSON.stringify({
						generatedAt: "2026-12-13T16:00:00.000Z",
						configured: false,
						demoMode: false,
						retentionDays: 60,
						maxCloudCoverPct: 35,
						freshestSensor: null,
						sensors: {
							"sentinel-2": {
								sensor: "sentinel-2",
								syncStatus: "unconfigured",
								lastAttemptAt: null,
								lastSuccessAt: null,
								latestScanId: null,
								scans: [],
							},
							"sentinel-1": {
								sensor: "sentinel-1",
								syncStatus: "unconfigured",
								lastAttemptAt: null,
								lastSuccessAt: null,
								latestScanId: null,
								scans: [],
							},
						},
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				);
			}
			return new Response(JSON.stringify(snapshot), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			});
		});
		vi.stubGlobal("fetch", fetchMock);
	});

	afterEach(() => {
		useMapStore.getState().reset();
		useMapLayerVisibilityStore.getState().resetLayerVisibility();
		window.localStorage.clear();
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

		// R4 check: snapshots fetched with zero query parameters
		const fetchedUrls = fetchMock.mock.calls.map((call) => String(call[0]));
		expect(fetchedUrls).toEqual(
			expect.arrayContaining([
				"/api/hydrometry/snapshot",
				"/api/weather/snapshot",
			]),
		);
		expect(fetchedUrls).toHaveLength(2);

		// Custom GeoJSON layer registered in useMapStore
		expect(useMapStore.getState().layers[HYDROMETRY_LAYER_ID]).toBeDefined();

		// 4 stations inside CLORINDA_MAX_BOUNDS render as in-bounds markers
		const asuncionMarker = screen.getByTestId("station-marker-dmh-asuncion");
		expect(asuncionMarker).not.toHaveAttribute("data-proxied");
		expect(asuncionMarker.style.left).toMatch(/px$/);
		expect(asuncionMarker.style.top).toMatch(/px$/);
		expect(screen.queryByTestId("station-marker-dmh-remanso")).not.toBeInTheDocument();

		// 5 outer stations render as edge indicators with inline positioning directly on the <button>
		const villetaEdge = screen.getByTestId("edge-indicator-dmh-villeta");
		expect(villetaEdge.tagName).toBe("BUTTON");
		expect(villetaEdge.style.left).toMatch(/px$/);
		expect(villetaEdge.style.top).toMatch(/px$/);
		expect(villetaEdge.style.transform).toContain("translate(");
		expect(villetaEdge.style.left).not.toContain("NaN");
		expect(villetaEdge.style.top).not.toContain("NaN");

		// Simulate MapLibre zoom/pan into tight Clorinda center so Asunción moves off-screen
		act(() => {
			mapRegistry.zoom = 13.5;
			mapRegistry.bounds = [-57.75, -25.31, -57.68, -25.26];
			mapRegistry.lastInstance?.emit("move");
		});

		await waitFor(() => {
			expect(
				screen.queryByTestId("station-marker-dmh-asuncion"),
			).not.toBeInTheDocument();
		});
		const asuncionEdge = screen.getByTestId("edge-indicator-dmh-asuncion");
		expect(asuncionEdge).toBeInTheDocument();
		expect(asuncionEdge).not.toHaveAttribute("data-proxied");
	});

	it("hides the MapLibre layer and the DOM station markers when hydrometry visibility is off, and restores them when back on", async () => {
		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		expect(
			await screen.findByTestId("station-marker-dmh-asuncion"),
		).toBeInTheDocument();
		expect(useMapStore.getState().layers[HYDROMETRY_LAYER_ID]?.visible).not.toBe(
			false,
		);

		act(() => {
			useMapLayerVisibilityStore.getState().setHydrometryVisible(false);
		});

		await waitFor(() => {
			expect(
				screen.queryByTestId("station-marker-dmh-asuncion"),
			).not.toBeInTheDocument();
		});
		expect(
			screen.queryByTestId("edge-indicator-dmh-villeta"),
		).not.toBeInTheDocument();
		expect(useMapStore.getState().layers[HYDROMETRY_LAYER_ID]?.visible).toBe(
			false,
		);

		act(() => {
			useMapLayerVisibilityStore.getState().setHydrometryVisible(true);
		});

		expect(
			await screen.findByTestId("station-marker-dmh-asuncion"),
		).toBeInTheDocument();
		expect(useMapStore.getState().layers[HYDROMETRY_LAYER_ID]?.visible).not.toBe(
			false,
		);
	});

	it("opens StationDetailDrawer via marker click or MapLibre canvas click and shows station details and stale error", async () => {
		const user = userEvent.setup();
		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const asuncionMarker = await screen.findByTestId(
			"station-marker-dmh-asuncion",
		);
		await user.click(asuncionMarker);

		const dialog = await screen.findByRole("dialog");
		expect(within(dialog).getByText("Asunción")).toBeInTheDocument();
		expect(within(dialog).getByText("3.12 m")).toBeInTheDocument();
		expect(within(dialog).getByText("312 cm")).toBeInTheDocument();
		expect(within(dialog).getByText(/DMH_ANNP_ZERO/)).toBeInTheDocument();
		expect(within(dialog).getByText("1.00 m")).toBeInTheDocument();
		expect(within(dialog).getByText("4.50 m")).toBeInTheDocument();
		expect(within(dialog).getByText("5.50 m")).toBeInTheDocument();
		expect(
			within(dialog).queryByRole("note", {
				name: "Nota de estación correlacionada",
			}),
		).not.toBeInTheDocument();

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
			within(villetaDialog).queryByText("Timeout temporal al consultar DMH"),
		).not.toBeInTheDocument();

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

	it("displays river levels in per-river tabs as compact cards with name, level and reading date, and zero R4 filter controls", async () => {
		const user = userEvent.setup();
		const { container } = renderWithMapConfig(null);

		const aside = await screen.findByRole("complementary", {
			name: "Niveles del río",
		});
		expect(within(aside).queryByText(/Actualizado:/)).not.toBeInTheDocument();

		const paraguayTab = await within(aside).findByRole("tab", {
			name: "Río Paraguay",
		});
		const pilcomayoTab = within(aside).getByRole("tab", {
			name: "Río Pilcomayo",
		});
		expect(paraguayTab).toHaveAttribute("aria-selected", "true");
		expect(pilcomayoTab).toHaveAttribute("aria-selected", "false");

		// Hero (PNA scale at Clorinda) is always visible; the rest stays collapsed
		const heroCard = await within(aside).findByTestId(
			"hero-level-card-ina-puerto-pilcomayo-pna",
		);
		expect(heroCard).toHaveTextContent("Puerto Pilcomayo · PNA");
		expect(heroCard).toHaveTextContent("3.40 m");
		expect(heroCard.getAttribute("aria-label")).toContain("Acá, en Clorinda");
		expect(heroCard.getAttribute("aria-label")).toContain(
			"+0.02 m en 24 h",
		);
		expect(within(aside).queryAllByRole("listitem")).toHaveLength(0);
		expect(
			within(aside).queryByTestId("level-card-ina-puerto-pilcomayo-sat"),
		).not.toBeInTheDocument();

		const upstreamCard = within(aside).getByTestId(
			"upstream-card-dmh-concepcion",
		);
		expect(upstreamCard).toHaveTextContent("Concepción");
		expect(upstreamCard).toHaveTextContent("2.80 m");
		expect(upstreamCard).toHaveTextContent("13 dic · 09:00");
		expect(within(aside).getByTestId("river-panel-paraguay")).toHaveAttribute(
			"data-state",
			"active",
		);
		expect(within(aside).getByTestId("river-panel-pilcomayo")).toHaveAttribute(
			"data-state",
			"inactive",
		);
		expect(within(aside).getByTestId("river-panel-pilcomayo")).toHaveAttribute(
			"aria-hidden",
			"true",
		);

		const seeMoreButton = within(aside).getByRole("button", {
			name: "Ver más (5)",
		});
		expect(seeMoreButton).toHaveAttribute("aria-expanded", "false");
		await user.click(seeMoreButton);
		expect(seeMoreButton).toHaveAttribute("aria-expanded", "true");
		expect(await within(aside).findAllByRole("listitem")).toHaveLength(5);
		const clorindaCard = within(aside).getByTestId(
			"level-card-ina-puerto-pilcomayo-sat",
		);
		expect(clorindaCard).toHaveTextContent("Puerto Pilcomayo · SAT");
		expect(clorindaCard).toHaveTextContent("7.20 m");
		expect(clorindaCard).toHaveTextContent("13 dic · 14:00");
		expect(clorindaCard.getAttribute("aria-label")).toContain(
			"Acá, en Clorinda",
		);
		expect(clorindaCard.getAttribute("aria-label")).toContain(
			"Desde ayer: +0.18 m",
		);
		expect(clorindaCard.getAttribute("aria-label")).toContain("Alerta");
		expect(clorindaCard).not.toHaveTextContent("Desde ayer");
		await user.click(
			within(aside).getByRole("button", { name: "Ver menos" }),
		);
		expect(within(aside).queryAllByRole("listitem")).toHaveLength(0);
		expect(aside.querySelectorAll("polyline")).toHaveLength(0);
		expect(within(aside).queryByRole("img")).not.toBeInTheDocument();

		await user.click(pilcomayoTab);
		expect(pilcomayoTab).toHaveAttribute("aria-selected", "true");
		expect(within(aside).getByTestId("river-panel-pilcomayo")).toHaveAttribute(
			"data-state",
			"active",
		);
		expect(within(aside).getByTestId("river-panel-paraguay")).toHaveAttribute(
			"data-state",
			"inactive",
		);
		// Hero is only shown on Río Paraguay tab
		expect(
			within(aside).queryByTestId("hero-level-card-ina-puerto-pilcomayo-pna"),
		).not.toBeInTheDocument();
		expect(within(aside).queryAllByRole("listitem")).toHaveLength(0);
		expect(within(aside).getByText("Misión La Paz")).toBeInTheDocument();
		const misionCard = within(aside).getByTestId(
			"upstream-card-ina-mision-la-paz",
		);
		expect(misionCard).toHaveTextContent("5.15 m");
		expect(misionCard).toHaveTextContent("13 dic · 09:00");
		expect(misionCard).toHaveTextContent("río arriba");
		expect(misionCard.getAttribute("aria-label")).toContain("Aguas arriba");
		expect(misionCard.getAttribute("aria-label")).toContain(
			"En la semana: +1.25 m",
		);
		expect(misionCard.getAttribute("aria-label")).toContain("Viene subiendo");
		expect(misionCard.getAttribute("aria-label")).toContain(
			"Ojo: viene la crecida",
		);
		expect(misionCard).toHaveTextContent("Sube");
		expect(misionCard).not.toHaveTextContent("Ojo: viene la crecida");
		await user.click(
			within(aside).getByRole("button", {
				name: "Ver más (1)",
			}),
		);
		expect(await within(aside).findAllByRole("listitem")).toHaveLength(1);
		expect(
			within(aside).getByTestId("level-card-ina-villa-guemes"),
		).toBeInTheDocument();

		// R4 exclusion: strictly zero filter inputs, searchboxes, comboboxes, or date pickers
		expect(screen.queryByRole("searchbox")).toBeNull();
		expect(screen.queryByRole("combobox")).toBeNull();
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(container.querySelectorAll("input, select").length).toBe(0);

		// Clicking upstream trend card opens its StationDetailDrawer
		await user.click(screen.getByTestId("upstream-card-ina-mision-la-paz"));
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

		// Close button collapses the levels drawer
		const closeButton = within(aside).getByRole("button", {
			name: "Cerrar niveles",
		});
		await user.click(closeButton);
		expect(
			screen.queryByTestId("desktop-sidebar-drawer"),
		).not.toBeInTheDocument();
		expect(
			within(screen.getByTestId("desktop-sidebar-rail")).getByRole("button", {
				name: "Niveles",
			}),
		).toHaveAttribute("aria-expanded", "false");
	});

	it("shows Puerto Pilcomayo widget when desktop levels drawer is closed and hides hero on Pilcomayo tab", async () => {
		const user = userEvent.setup();
		renderWithMapConfig(null);

		const aside = await screen.findByRole("complementary", {
			name: "Niveles del río",
		});
		expect(
			screen.queryByTestId("pilcomayo-level-widget"),
		).not.toBeInTheDocument();

		expect(
			await within(aside).findByTestId(
				"hero-level-card-ina-puerto-pilcomayo-pna",
			),
		).toBeInTheDocument();

		await user.click(within(aside).getByRole("tab", { name: "Río Pilcomayo" }));

		expect(
			within(aside).queryByTestId("hero-level-card-ina-puerto-pilcomayo-pna"),
		).not.toBeInTheDocument();
		expect(
			within(aside).queryByTestId("reference-comparator"),
		).not.toBeInTheDocument();

		await user.click(screen.getByTestId("desktop-sidebar-collapse-handle"));
		const widget = await screen.findByTestId("pilcomayo-level-widget");
		expect(widget).toHaveTextContent("Río Paraguay");
		expect(widget).toHaveTextContent("Puerto Pilcomayo · PNA");
		expect(widget).toHaveTextContent("3.40 m");

		await user.click(
			within(screen.getByTestId("desktop-sidebar-rail")).getByRole("button", {
				name: "Clima",
			}),
		);
		expect(screen.getByTestId("pilcomayo-level-widget")).toHaveTextContent(
			"3.40 m",
		);
	});

	it("shows 1-point and flat 7-day trends as dates without NaN and supports window resize fallback", async () => {
		const user = userEvent.setup();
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
			name: "Niveles del río",
		});
		const concepcionCard = await within(aside).findByTestId(
			"upstream-card-dmh-concepcion",
		);
		expect(concepcionCard).toHaveTextContent("2.80 m");
		expect(concepcionCard).toHaveTextContent("13 dic · 09:00");

		await user.click(
			within(aside).getByRole("tab", { name: "Río Pilcomayo" }),
		);
		const misionCard = await within(aside).findByTestId(
			"upstream-card-ina-mision-la-paz",
		);
		expect(misionCard).toHaveTextContent("5.15 m");
		expect(misionCard).toHaveTextContent("13 dic · 09:00");
		expect(aside.querySelectorAll("polyline")).toHaveLength(0);
		expect(aside.textContent).not.toContain("NaN");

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
			name: "Niveles del río",
		});
		// Collapsed: only the hero and the upstream card announce missing data
		const paraguayPanel = await within(aside).findByTestId(
			"river-panel-paraguay",
		);
		expect(
			await within(paraguayPanel).findAllByText("Sin medición"),
		).toHaveLength(2);
		expect(
			within(aside).getByTestId("hero-level-card-ina-puerto-pilcomayo-pna"),
		).toHaveTextContent("Sin medición");
		expect(
			within(aside).getByTestId("upstream-card-dmh-concepcion"),
		).toHaveTextContent("S/D");
		await user.click(
			within(aside).getByRole("button", {
				name: "Ver más (5)",
			}),
		);
		expect(
			await within(paraguayPanel).findAllByText("Sin medición"),
		).toHaveLength(7);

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
		fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
			if (String(input).includes("/api/hydrometry/snapshot")) {
				throw new Error("Fallo de red");
			}
			return new Response(
				JSON.stringify({
					generatedAt: "2026-12-13T16:00:00.000Z",
					configured: false,
					demoMode: false,
					retentionDays: 60,
					maxCloudCoverPct: 35,
					freshestSensor: null,
					sensors: {
						"sentinel-2": {
							sensor: "sentinel-2",
							syncStatus: "unconfigured",
							lastAttemptAt: null,
							lastSuccessAt: null,
							latestScanId: null,
							scans: [],
						},
						"sentinel-1": {
							sensor: "sentinel-1",
							syncStatus: "unconfigured",
							lastAttemptAt: null,
							lastSuccessAt: null,
							latestScanId: null,
							scans: [],
						},
					},
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		});
		renderWithMapConfig(null);
		expect(await screen.findByRole("alert")).toHaveTextContent("Fallo de red");
		expect(
			screen.getAllByRole("region", {
				name: "Mapa de Clorinda y zona aledaña",
			}).length,
		).toBeGreaterThan(0);
	});

	it("keeps edge indicators clear of measured desktop sidebar HUD bounds and bounds horizontal indicator widths", async () => {
		mapRegistry.zoom = 13.5;
		mapRegistry.bounds = [-57.75, -25.31, -57.68, -25.26];

		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				if (this.dataset.testid === "desktop-sidebar-container") {
					return {
						width: 440,
						height: 768,
						top: 0,
						left: 0,
						right: 440,
						bottom: 768,
						x: 0,
						y: 0,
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

			// Verify none of the edge indicators sit inside measured sidebar [0, 440] x [0, 768]
			const insideHud = x >= 0 && x <= 440 && y >= 0 && y <= 768;
			expect(insideHud).toBe(false);
		}
	});

	it("surfaces visible and accessible stale/error indicators on markers, edge indicators, and level cards during partial outage with cached readings", async () => {
		const snapshot = buildSampleSnapshot();
		snapshot.stations = snapshot.stations.map((station) => {
			if (station.id === "dmh-asuncion") {
				return {
					...station,
					syncStatus: "stale",
					lastError: "Timeout temporal DMH Asunción",
				};
			}
			if (station.id === "dmh-ita-enramada") {
				return {
					...station,
					syncStatus: "error",
					lastError: "Error de sincronización DMH Itá Enramada",
				};
			}
			if (station.id === "dmh-villeta") {
				return {
					...station,
					syncStatus: "stale",
					lastError: "Timeout temporal DMH Villeta",
				};
			}
			if (station.id === "ina-formosa-sat") {
				return {
					...station,
					syncStatus: "error",
					lastError: "HTTP 503 INA Formosa",
				};
			}
			if (station.id === "ina-villa-guemes") {
				return {
					...station,
					reading: null,
					syncStatus: "error",
					lastError: "HTTP 503 INA Güemes",
				};
			}
			if (station.id === "dmh-concepcion") {
				return {
					...station,
					syncStatus: "stale",
					lastError: "Timeout temporal DMH Concepción",
				};
			}
			return station;
		});

		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify(snapshot), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);

		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const asuncionMarker = await screen.findByTestId(
			"station-marker-dmh-asuncion",
		);
		expect(asuncionMarker).toHaveTextContent("3.12 m");
		expect(asuncionMarker).toHaveTextContent("Desactualizado");
		expect(asuncionMarker.getAttribute("aria-label")).toContain(
			"Desactualizado",
		);

		const itaEnramadaMarker = screen.getByTestId(
			"station-marker-dmh-ita-enramada",
		);
		expect(itaEnramadaMarker).toHaveTextContent("3.40 m");
		expect(itaEnramadaMarker).toHaveTextContent("Error de sincronización");
		expect(itaEnramadaMarker.getAttribute("aria-label")).toContain(
			"Error de sincronización",
		);

		const villetaEdge = screen.getByTestId("edge-indicator-dmh-villeta");
		expect(villetaEdge).toHaveTextContent("2.95 m");
		expect(villetaEdge).toHaveTextContent("Desactualizado");
		expect(villetaEdge.getAttribute("aria-label")).toContain("Desactualizado");

		const formosaEdge = screen.getByTestId("edge-indicator-ina-formosa-sat");
		expect(formosaEdge).toHaveTextContent("3.40 m");
		expect(formosaEdge).toHaveTextContent("Error de sincronización");
		expect(formosaEdge.getAttribute("aria-label")).toContain(
			"Error de sincronización",
		);

		// When reading is null, levelText already shows sync status without duplicating the badge
		const guemesEdge = screen.getByTestId("edge-indicator-ina-villa-guemes");
		expect(
			within(guemesEdge).getAllByText("Error de sincronización"),
		).toHaveLength(1);

		const user = userEvent.setup();
		const paraguayTrendCard = screen.getByTestId(
			"upstream-card-dmh-concepcion",
		);
		expect(paraguayTrendCard).toHaveTextContent("2.80 m");
		expect(paraguayTrendCard.getAttribute("aria-label")).toContain(
			"Desactualizado",
		);
		expect(paraguayTrendCard).not.toHaveTextContent("Desactualizado");

		// Healthy "ok" stations stay clean without degraded sync badges
		const pilcomayoMarker = screen.getByTestId(
			"station-marker-ina-puerto-pilcomayo-sat",
		);
		expect(pilcomayoMarker).not.toHaveTextContent("Desactualizado");
		expect(pilcomayoMarker).not.toHaveTextContent("Error de sincronización");

		await user.click(screen.getByRole("tab", { name: "Río Pilcomayo" }));
		const pilcomayoTrendCard = screen.getByTestId(
			"upstream-card-ina-mision-la-paz",
		);
		expect(pilcomayoTrendCard).not.toHaveTextContent("Desactualizado");
		expect(pilcomayoTrendCard.getAttribute("aria-label")).not.toContain(
			"Desactualizado",
		);
		expect(pilcomayoTrendCard.getAttribute("aria-label")).not.toContain(
			"Error de sincronización",
		);
	});

	it("renders proxied station markers and edge indicators with correlation attribution", async () => {
		const snapshot = buildSampleSnapshot();
		snapshot.stations.push({
			...snapshot.stations.find((s) => s.id === "dmh-asuncion")!,
			id: "test-proxy-station",
			name: "Estación correlacionada",
			isProxied: true,
			proxySourceStationId: "dmh-asuncion",
			proxyNote: "Correlated via DMH Asunción (2000086218)",
		});
		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify(snapshot), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);

		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const proxyMarker = await screen.findByTestId(
			"station-marker-test-proxy-station",
		);
		expect(proxyMarker).toHaveAttribute("data-proxied", "true");
		expect(proxyMarker).toHaveTextContent("Correlación Asunción");
		expect(proxyMarker.className).toContain("border-dashed");

		await userEvent.setup().click(proxyMarker);
		const dialog = await screen.findByRole("dialog");
		expect(
			within(dialog).getByText(
				"Estación correlacionada (fuente: Asunción)",
			),
		).toBeInTheDocument();
	});

	it("renders StationDetailDrawer correlated-station attribution when isProxied is true and proxyNote is null or blank", () => {
		const asuncion = buildSampleSnapshot().stations.find(
			(s) => s.id === "dmh-asuncion",
		);
		expect(asuncion).toBeDefined();
		if (!asuncion) {
			return;
		}
		const proxyStation = {
			...asuncion,
			id: "test-proxy-station",
			name: "Estación correlacionada",
			isProxied: true,
			proxySourceStationId: "dmh-asuncion",
		};

		const { rerender } = render(
			<StationDetailDrawer
				station={{ ...proxyStation, proxyNote: null }}
				proxySourceStationName="Asunción"
				onClose={vi.fn()}
			/>,
		);

		const note = screen.getByRole("note", {
			name: "Nota de estación correlacionada",
		});
		expect(note).toHaveTextContent("Estación correlacionada (fuente: Asunción)");
		expect(note.querySelector('p[lang="en"]')).toBeNull();

		rerender(
			<StationDetailDrawer
				station={{ ...proxyStation, proxyNote: "   " }}
				proxySourceStationName={null}
				onClose={vi.fn()}
			/>,
		);

		const fallbackNote = screen.getByRole("note", {
			name: "Nota de estación correlacionada",
		});
		expect(fallbackNote).toHaveTextContent(
			"Estación correlacionada (fuente: dmh-asuncion)",
		);
		expect(fallbackNote.querySelector('p[lang="en"]')).toBeNull();
	});

	it("renders -0 in-memory readings without negative zero in StationDetailDrawer (m and cm)", () => {
		const guemes = buildSampleSnapshot().stations.find(
			(s) => s.id === "ina-villa-guemes",
		)!;

		const { rerender } = render(
			<StationDetailDrawer
				station={{
					...guemes,
					reading: {
						...guemes.reading!,
						levelMeters: -0,
						rawValue: -0,
						rawUnit: "m",
						dailyDeltaMeters: -0,
						alertMarginMeters: -0,
					},
				}}
				onClose={vi.fn()}
			/>,
		);

		const dialog = screen.getByRole("dialog");
		expect(dialog.textContent).not.toContain("-0.00");
		expect(within(dialog).getByText("0.00 (en metros)")).toBeInTheDocument();

		rerender(
			<StationDetailDrawer
				station={{
					...guemes,
					reading: {
						...guemes.reading!,
						levelMeters: -0,
						rawValue: -0,
						rawUnit: "cm",
						dailyDeltaMeters: -0,
						alertMarginMeters: null,
					},
				}}
				onClose={vi.fn()}
			/>,
		);

		expect(dialog.textContent).not.toContain("-0 cm");
		expect(dialog.textContent).not.toContain("-0.00");
		expect(within(dialog).getByText("0 cm")).toBeInTheDocument();
	});

	it("shows the mobile bottom bar and opens the levels sheet on compact viewports", async () => {
		const user = userEvent.setup();
		vi.stubGlobal(
			"matchMedia",
			vi.fn((query: string) => ({
				matches: query === "(max-width: 639px)",
				media: query,
				onchange: null,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				addListener: vi.fn(),
				removeListener: vi.fn(),
				dispatchEvent: vi.fn(),
			})),
		);

		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		expect(
			screen.queryByRole("complementary", {
				name: "Niveles del río",
			}),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /Cambiar tema/i }),
		).not.toBeInTheDocument();

		const bottomBar = await screen.findByTestId("mobile-bottom-bar");
		const levelsTab = within(bottomBar).getByRole("button", {
			name: "Niveles",
		});
		expect(
			within(bottomBar).queryByRole("button", { name: "Ajustes" }),
		).not.toBeInTheDocument();
		const addButton = within(bottomBar).getByRole("button", {
			name: "Agregar punto en el mapa",
		});
		expect(levelsTab).toHaveAttribute("aria-pressed", "false");

		const asuncionMarker = await screen.findByTestId(
			"station-marker-dmh-asuncion",
		);
		expect(asuncionMarker.textContent?.trim()).toBe("3.12 m");
		expect(asuncionMarker).not.toHaveTextContent("Asunción");
		expect(asuncionMarker.getAttribute("aria-label")).toContain("Asunción");
		expect(asuncionMarker.className).toContain("rounded-full");
		expect(asuncionMarker.className).toContain("min-h-11");
		expect(asuncionMarker.className).toContain("w-max");
		expect(within(asuncionMarker).getByText("3.12 m")).toHaveClass(
			"whitespace-nowrap",
		);
		expect(
			document.querySelectorAll('[data-testid^="edge-indicator-"]'),
		).toHaveLength(0);

		expect(addButton).toHaveAttribute("aria-pressed", "false");
		await user.click(addButton);
		expect(addButton).toHaveAttribute("aria-pressed", "true");
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);
		await user.click(addButton);
		expect(addButton).toHaveAttribute("aria-pressed", "false");
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		expect(levelsTab).toHaveAttribute("aria-pressed", "false");

		await user.click(levelsTab);
		expect(levelsTab).toHaveAttribute("aria-pressed", "true");
		const levelsDialog = await screen.findByRole("dialog");
		const levelsPopup = document.querySelector<HTMLElement>(
			'[data-slot="drawer-popup"]',
		);
		expect(levelsPopup).toHaveClass("after:hidden");
		const sharedDrawerPopupStyle = levelsPopup?.getAttribute("style");
		expect(sharedDrawerPopupStyle).toContain(
			"bottom: var(--mobile-drawer-bottom-offset)",
		);
		expect(sharedDrawerPopupStyle).toContain(
			"height: var(--mobile-drawer-height)",
		);
		expect(
			within(levelsDialog).getByText("Niveles del río"),
		).toBeInTheDocument();
		expect(
			within(levelsDialog).queryByText(/Actualizado:/),
		).not.toBeInTheDocument();
		expect(
			within(levelsDialog).getByRole("tab", { name: "Río Paraguay" }),
		).toHaveAttribute("aria-selected", "true");
		expect(
			within(levelsDialog).getByTestId("upstream-card-dmh-concepcion"),
		).toBeInTheDocument();

		await user.click(
			within(levelsDialog).getByRole("tab", { name: "Río Pilcomayo" }),
		);
		const pilcomayoCard = within(levelsDialog).getByTestId(
			"upstream-card-ina-mision-la-paz",
		);
		expect(pilcomayoCard).toBeInTheDocument();
		expect(pilcomayoCard).toHaveTextContent("5.15 m");
		expect(pilcomayoCard).toHaveTextContent("13 dic · 09:00");
		expect(pilcomayoCard.getAttribute("aria-label")).toContain(
			"viene la crecida",
		);
		expect(pilcomayoCard.getAttribute("aria-label")).toContain("Aguas arriba");
		expect(pilcomayoCard).not.toHaveTextContent("Ojo: viene la crecida");

		await user.click(levelsTab);
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});
		expect(levelsTab).toHaveAttribute("aria-pressed", "false");

		const phonesTab = within(bottomBar).getByRole("button", {
			name: "Teléfonos útiles",
		});
		expect(phonesTab).toHaveAttribute("aria-pressed", "false");
		await user.click(phonesTab);
		expect(phonesTab).toHaveAttribute("aria-pressed", "true");
		const phonesDialog = await screen.findByRole("dialog");
		const phonesPopup = document.querySelector<HTMLElement>(
			'[data-slot="drawer-popup"]',
		);
		expect(phonesPopup).toHaveClass("after:hidden");
		expect(phonesPopup?.getAttribute("style")).toBe(sharedDrawerPopupStyle);
		expect(
			within(phonesDialog).getByText("Teléfonos útiles"),
		).toBeInTheDocument();
		expect(
			within(phonesDialog).getByText(/para llamar al número principal/),
		).toHaveTextContent(
			"Tocá el teléfono para llamar al número principal. Si no atienden, tocá el + para ver los demás números.",
		);
		expect(
			within(phonesDialog).getByRole("link", {
				name: "Llamar a Bomberos al 3718 562269",
			}),
		).toHaveAttribute("href", "tel:+543718562269");
		expect(
			within(phonesDialog).queryByRole("link", {
				name: "Llamar a Guardia de REFSA al 3704 439800",
			}),
		).not.toBeInTheDocument();
		await user.click(
			within(phonesDialog).getByRole("button", {
				name: "Ver números de Guardia de REFSA",
			}),
		);
		expect(
			within(phonesDialog).getByRole("link", {
				name: "Llamar a Guardia de REFSA al 3704 439800",
			}),
		).toHaveAttribute("href", "tel:+543704439800");
		await user.click(phonesTab);
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});
		expect(phonesTab).toHaveAttribute("aria-pressed", "false");

		const settingsButton = screen.getByRole("button", { name: "Ajustes" });
		await user.click(settingsButton);
		const darkRadio = await screen.findByRole("radio", {
			name: /Oscuro/,
		});
		expect(darkRadio).toHaveAttribute("aria-checked", "false");
		await user.click(darkRadio);
		expect(useThemeStore.getState().theme).toBe("dark");
		expect(document.documentElement.classList.contains("dark")).toBe(true);
		expect(darkRadio).toHaveAttribute("aria-checked", "true");

		const systemRadio = screen.getByRole("radio", {
			name: /Sistema/,
		});
		await user.click(systemRadio);
		expect(useThemeStore.getState().theme).toBe("system");
		expect(document.documentElement.classList.contains("dark")).toBe(false);

		await user.click(settingsButton);

		await user.click(levelsTab);
		const levelsDialog2 = await screen.findByRole("dialog");
		expect(
			within(levelsDialog2).getByText("Niveles del río"),
		).toBeInTheDocument();
		expect(
			within(levelsDialog2).getByRole("tab", { name: "Río Pilcomayo" }),
		).toHaveAttribute("aria-selected", "true");
		await user.click(
			within(levelsDialog2).getByTestId("upstream-card-ina-mision-la-paz"),
		);
		await waitFor(() => {
			expect(
				screen.queryByTestId("upstream-card-ina-mision-la-paz"),
			).not.toBeInTheDocument();
		});
		const stationDialogFromCard = await screen.findByRole("dialog");
		expect(
			within(stationDialogFromCard).getByText("Variación diaria"),
		).toBeInTheDocument();
		await user.click(
			within(stationDialogFromCard).getByRole("button", {
				name: "Cerrar detalle de estación",
			}),
		);
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});

		await user.click(asuncionMarker);
		const dialog = await screen.findByRole("dialog");
		expect(
			document.querySelector('[data-slot="drawer-popup"]'),
		).toHaveAttribute("data-swipe-axis", "y");
		expect(within(dialog).getByText("Variación diaria")).toBeInTheDocument();
		expect(
			within(dialog).queryByText("Referencia correlacionada"),
		).not.toBeInTheDocument();
		expect(
			within(dialog).queryByText(/Estación correlacionada \(fuente:/),
		).not.toBeInTheDocument();

		const details = dialog.querySelector("details");
		expect(details).not.toBeNull();
		expect(details).not.toHaveAttribute("open");
		expect(within(details!).getByText("Detalle técnico")).toBeInTheDocument();
		expect(within(details!).getByText("312 cm")).toBeInTheDocument();
		expect(within(details!).getByText(/DMH_ANNP_ZERO/)).toBeInTheDocument();
		expect(within(details!).getByText("DMH Paraguay")).toBeInTheDocument();
		expect(
			within(details!).getByText("Niveles de referencia oficiales"),
		).toBeInTheDocument();

		await user.click(
			within(dialog).getByRole("button", {
				name: "Cerrar detalle de estación",
			}),
		);
		await waitFor(() => {
			expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
		});

		act(() => {
			mapRegistry.zoom = 13.5;
			mapRegistry.bounds = [-57.75, -25.31, -57.68, -25.26];
			mapRegistry.lastInstance?.emit("move");
		});

		await waitFor(() => {
			expect(
				screen.queryByTestId("edge-indicator-dmh-asuncion"),
			).not.toBeInTheDocument();
		});
		expect(
			document.querySelectorAll('[data-testid^="edge-indicator-"]'),
		).toHaveLength(0);
	});

	it("covers low/evacuation flood icons, falling trends, TrendSparkline alert line, ResizeObserver HUD updates, 7.5d/8d out-of-window río arriba state, and missing-station trend guard", async () => {
		const observerCallbacks: Array<() => void> = [];
		class TriggerableResizeObserver {
			constructor(cb: () => void) {
				observerCallbacks.push(cb);
			}
			observe() {}
			disconnect() {}
			unobserve() {}
		}
		vi.stubGlobal("ResizeObserver", TriggerableResizeObserver);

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

		const snapshot = buildSampleSnapshot();
		snapshot.stations = snapshot.stations.map((station) => {
			if (station.id === "dmh-asuncion") {
				return {
					...station,
					reading: { ...station.reading!, floodStatus: "low" },
				};
			}
			if (station.id === "ina-puerto-pilcomayo-pna") {
				return {
					...station,
					reading: { ...station.reading!, floodStatus: "evacuation" },
				};
			}
			return station;
		});
		snapshot.upstreamTrends[0].points = [
			{ observedAt: "2026-12-07T12:00:00.000Z", levelMeters: 4.9 },
			{ observedAt: "2026-12-13T12:00:00.000Z", levelMeters: 5.8 },
		];
		snapshot.upstreamTrends[1].trendDirection = "falling";
		snapshot.upstreamTrends[1].deltaMeters = -0.35;

		fetchMock.mockResolvedValueOnce(
			new Response(JSON.stringify(snapshot), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			}),
		);

		const { unmount } = renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const asuncionMarker = await screen.findByTestId(
			"station-marker-dmh-asuncion",
		);
		expect(asuncionMarker.getAttribute("aria-label")).toContain("Aguas bajas");
		const pnaMarker = screen.getByTestId(
			"station-marker-ina-puerto-pilcomayo-pna",
		);
		expect(pnaMarker.getAttribute("aria-label")).toContain("Evacuación");

		const aside = screen.getByRole("complementary", {
			name: "Niveles del río",
		});
		const concepcionCard = within(aside).getByTestId(
			"upstream-card-dmh-concepcion",
		);
		expect(concepcionCard.getAttribute("aria-label")).toContain(
			"Viene bajando",
		);
		expect(concepcionCard).not.toHaveTextContent("Viene bajando");
		expect(aside.querySelectorAll("polyline")).toHaveLength(0);

		// Trigger ResizeObserver callback on RiverLevelsPanel
		act(() => {
			for (const cb of observerCallbacks) {
				cb();
			}
		});

		// Render RiverLevelsPanel without onBoundsChange and with 7.5d/8d out-of-window reading
		const mlpStation = snapshot.stations.find(
			(s) => s.id === "ina-mision-la-paz",
		)!;
		const { unmount: unmountPanel } = render(
			<RiverLevelsPanel
				upstreamTrends={[
					{
						...snapshot.upstreamTrends[0],
						latestLevelMeters: null,
						earliestLevelMeters: null,
						deltaMeters: null,
						trendDirection: null,
						floodRiseApproaching: false,
						points: [],
					},
				]}
				stations={[
					{
						...mlpStation,
						reading: {
							...mlpStation.reading!,
							levelMeters: 5.8,
							observedAt: "2026-12-06T07:00:00.000Z",
						},
					},
				]}
				isLoading={false}
				isError={false}
				errorMessage={null}
				lastSuccessfulSyncAt={snapshot.lastSuccessfulSyncAt}
				onSelectStation={vi.fn()}
			/>,
		);
		const directAside = screen.getAllByRole("complementary", {
			name: "Niveles del río",
		})[1]!;
		expect(within(directAside).getByText("5.80 m")).toBeInTheDocument();
		expect(within(directAside).getByText("6 dic · 04:00")).toBeInTheDocument();
		expect(
			within(directAside)
				.getByTestId("upstream-card-ina-mision-la-paz")
				.getAttribute("aria-label"),
		).toContain("Sin comparación esta semana");

		// A trend without its station in the snapshot renders no card and no drawer
		unmountPanel();
		unmount();
		const missingStationSnapshot = buildSampleSnapshot();
		missingStationSnapshot.stations = missingStationSnapshot.stations.filter(
			(s) => s.id !== "ina-mision-la-paz",
		);
		fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes("/api/weather/snapshot")) {
				return new Response(
					JSON.stringify({
						generatedAt: "2026-12-13T16:00:00.000Z",
						lastSyncAt: null,
						lastSuccessfulSyncAt: null,
						cities: [],
					}),
					{
						status: 200,
						headers: { "Content-Type": "application/json" },
					},
				);
			}
			return new Response(JSON.stringify(missingStationSnapshot), {
				status: 200,
				headers: { "Content-Type": "application/json" },
			});
		});
		const user = userEvent.setup();
		renderWithMapConfig("https://example.com/clorinda.pmtiles");
		await screen.findByTestId("upstream-card-dmh-concepcion");
		await user.click(screen.getByRole("tab", { name: "Río Pilcomayo" }));
		await user.click(
			screen.getByRole("button", { name: "Ver más (1)" }),
		);
		expect(screen.getByTestId("level-card-ina-villa-guemes")).toBeInTheDocument();
		expect(
			screen.queryByTestId("upstream-card-ina-mision-la-paz"),
		).not.toBeInTheDocument();
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("toggles desktop sidebar rail between Niveles, Clima, Teléfonos útiles, Información, and Ajustes", async () => {
		const user = userEvent.setup();
		renderWithMapConfig("https://example.com/clorinda.pmtiles");

		const rail = await screen.findByTestId("desktop-sidebar-rail");
		const levelsBtn = within(rail).getByRole("button", { name: "Niveles" });
		const weatherBtn = within(rail).getByRole("button", { name: "Clima" });
		const phonesBtn = within(rail).getByRole("button", {
			name: "Teléfonos útiles",
		});
		const infoBtn = within(rail).getByRole("button", {
			name: "Información del mapa y contacto",
		});
		const settingsBtn = within(rail).getByRole("button", {
			name: "Ajustes",
		});

		expect(levelsBtn).toHaveAttribute("aria-expanded", "true");
		expect(weatherBtn).toHaveAttribute("aria-expanded", "false");
		expect(screen.getByTestId("desktop-sidebar-drawer")).toHaveAttribute(
			"data-section",
			"levels",
		);

		await user.click(weatherBtn);
		expect(levelsBtn).toHaveAttribute("aria-expanded", "false");
		expect(weatherBtn).toHaveAttribute("aria-expanded", "true");
		expect(screen.getByTestId("weather-panel-clorinda")).toBeVisible();

		await user.click(phonesBtn);
		expect(phonesBtn).toHaveAttribute("aria-expanded", "true");
		expect(screen.getByText("Defensa Civil")).toBeVisible();

		await user.click(infoBtn);
		expect(infoBtn).toHaveAttribute("aria-expanded", "true");
		expect(
			screen.getByText("Datos comunitarios y no oficiales"),
		).toBeVisible();

		await user.click(settingsBtn);
		expect(settingsBtn).toHaveAttribute("aria-expanded", "true");
		const settingsDrawer = screen.getByTestId("desktop-sidebar-drawer");
		expect(settingsDrawer).toHaveAttribute("data-section", "settings");
		expect(
			within(settingsDrawer).getByRole("radio", { name: "Sistema" }),
		).toHaveTextContent("Sistema");
		expect(
			within(settingsDrawer).getByRole("radio", { name: "Claro" }),
		).toHaveTextContent("Claro");
		expect(
			within(settingsDrawer).getByRole("radio", { name: "Oscuro" }),
		).toHaveTextContent("Oscuro");
		expect(
			within(settingsDrawer).getByRole("radio", { name: "Normal" }),
		).toHaveTextContent("Normal");
		expect(
			within(settingsDrawer).getByRole("switch", {
				name: /Notificaciones del río/i,
			}),
		).toBeVisible();
		expect(screen.getByTestId("pilcomayo-level-widget")).toBeVisible();

		await user.click(screen.getByTestId("desktop-sidebar-collapse-handle"));
		expect(
			screen.queryByTestId("desktop-sidebar-drawer"),
		).not.toBeInTheDocument();
	});
});
