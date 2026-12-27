import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import {
	MAP_LAYER_VISIBILITY_STORAGE_KEY,
	useMapLayerVisibilityStore,
} from "@/features/map/layer-visibility.store";
import { SENTINEL_AOI_BOUNDS } from "../../../../shared/sentinel";
import { MapLayersPanel } from "./MapLayersPanel";

const offlineMocks = vi.hoisted(() => ({
	download: vi.fn(),
	getStats: vi.fn(),
	clear: vi.fn(),
}));

const sentinelMocks = vi.hoisted(() => ({
	useSentinelSnapshot: vi.fn(),
}));

vi.mock("@/features/sentinel/use-sentinel-snapshot", () => ({
	SENTINEL_SNAPSHOT_QUERY_KEY: ["sentinel", "snapshot"],
	useSentinelSnapshot: sentinelMocks.useSentinelSnapshot,
}));

function renderPanel() {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		<QueryClientProvider client={queryClient}>
			<MapLayersPanel />
		</QueryClientProvider>,
	);
}

vi.mock("@/features/map/pmtiles-protocol", () => ({
	downloadClorindaTilesOffline: offlineMocks.download,
}));

vi.mock("@/features/map/pmtiles-tile-cache", () => ({
	getPmtilesCacheStats: offlineMocks.getStats,
	clearPmtilesCache: offlineMocks.clear,
}));

vi.mock("@/features/map/map.config", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("@/features/map/map.config")>();
	return {
		...actual,
		DEFAULT_MAP_CONFIG: {
			...actual.DEFAULT_MAP_CONFIG,
			pmtilesUrl: "https://tiles.example.com/clorinda-20261213.pmtiles",
		},
	};
});

beforeEach(() => {
	window.localStorage.clear();
	useMapLayerVisibilityStore.getState().resetLayerVisibility();
	offlineMocks.download.mockReset();
	offlineMocks.getStats.mockReset();
	offlineMocks.clear.mockReset();
	offlineMocks.download.mockResolvedValue({
		total: 418,
		downloaded: 418,
		failed: 0,
	});
	offlineMocks.getStats.mockResolvedValue({
		cacheName: "rio-clorinda-pmtiles-test",
		entries: 0,
		bytes: 0,
	});
	offlineMocks.clear.mockResolvedValue(true);
	sentinelMocks.useSentinelSnapshot.mockReset();
	sentinelMocks.useSentinelSnapshot.mockReturnValue({
		data: {
			generatedAt: "2026-12-21T15:00:00.000Z",
			configured: true,
			demoMode: false,
			retentionDays: 60,
			maxCloudCoverPct: 35,
			freshestSensor: "sentinel-1",
			sensors: {
				"sentinel-2": {
					sensor: "sentinel-2",
					syncStatus: "ok",
					lastAttemptAt: "2026-12-21T12:00:00.000Z",
					lastSuccessAt: "2026-12-21T12:00:00.000Z",
					latestScanId: "s2-1",
					scans: [
						{
							id: "s2-1",
							sensor: "sentinel-2",
							sceneId: "S2_1",
							capturedAt: "2026-12-19T13:30:00.000Z",
							cloudCoverPct: 10,
							imageUrl: "/api/sentinel/scans/s2-1/image",
							width: 2400,
							height: 1876,
							bounds: [...SENTINEL_AOI_BOUNDS],
						},
					],
				},
				"sentinel-1": {
					sensor: "sentinel-1",
					syncStatus: "ok",
					lastAttemptAt: "2026-12-21T12:00:00.000Z",
					lastSuccessAt: "2026-12-21T12:00:00.000Z",
					latestScanId: "s1-1",
					scans: [
						{
							id: "s1-1",
							sensor: "sentinel-1",
							sceneId: "S1_1",
							capturedAt: "2026-12-20T09:30:00.000Z",
							cloudCoverPct: null,
							imageUrl: "/api/sentinel/scans/s1-1/image",
							width: 2400,
							height: 1876,
							bounds: [...SENTINEL_AOI_BOUNDS],
						},
					],
				},
			},
		},
		isLoading: false,
	});
});

afterEach(() => {
	window.localStorage.clear();
	useMapLayerVisibilityStore.getState().resetLayerVisibility();
});

describe("MapLayersPanel", () => {
	it("opens on the Puntos tab listing every marker type, keeping indicators hidden", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));

		expect(screen.getByRole("tab", { name: "Puntos" })).toHaveAttribute(
			"aria-selected",
			"true",
		);
		expect(
			screen.getByRole("tab", { name: "Indicadores" }),
		).toHaveAttribute("aria-selected", "false");
		expect(
			await screen.findByRole("switch", { name: "Calle inundada" }),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.getByRole("switch", { name: "Árbol caído" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Poste caído" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Punto de donaciones" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Sin especificar" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("switch", { name: "Estaciones hidrométricas" }),
		).not.toBeInTheDocument();
	});

	it("shows indicator toggles including road closures only on the Indicadores tab", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));
		await user.click(screen.getByRole("tab", { name: "Indicadores" }));

		expect(
			await screen.findByRole("switch", {
				name: "Estaciones hidrométricas",
			}),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.getByRole("switch", {
				name: "Cortes de circulación",
			}),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.queryByRole("switch", { name: "Calle inundada" }),
		).not.toBeInTheDocument();
	});

	it("toggles road closures from the Indicadores tab and persists the choice", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));
		await user.click(screen.getByRole("tab", { name: "Indicadores" }));
		const closuresSwitch = await screen.findByRole("switch", {
			name: "Cortes de circulación",
		});
		await user.click(closuresSwitch);

		expect(closuresSwitch).toHaveAttribute("aria-checked", "false");
		expect(useMapLayerVisibilityStore.getState().roadClosures).toBe(false);

		const raw = window.localStorage.getItem(
			MAP_LAYER_VISIBILITY_STORAGE_KEY,
		);
		expect(raw).toBeTruthy();
		const persisted = JSON.parse(raw ?? "{}") as {
			state: { roadClosures: boolean };
		};
		expect(persisted.state.roadClosures).toBe(false);
	});

	it("moves between tabs with arrow, Home and End keys", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));
		const pointsTab = await screen.findByRole("tab", { name: "Puntos" });
		const indicatorsTab = screen.getByRole("tab", {
			name: "Indicadores",
		});
		pointsTab.focus();

		await user.keyboard("{ArrowRight}");
		expect(indicatorsTab).toHaveAttribute("aria-selected", "true");
		expect(indicatorsTab).toHaveFocus();

		await user.keyboard("{ArrowLeft}");
		expect(pointsTab).toHaveAttribute("aria-selected", "true");
		expect(pointsTab).toHaveFocus();

		await user.keyboard("{End}");
		const satelliteTab = screen.getByRole("tab", { name: "Satélite" });
		expect(satelliteTab).toHaveAttribute("aria-selected", "true");
		expect(satelliteTab).toHaveFocus();

		await user.keyboard("{Home}");
		expect(pointsTab).toHaveAttribute("aria-selected", "true");
		expect(pointsTab).toHaveFocus();
	});

	it("toggles Sentinel sensors and opacity from the Satélite tab", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));
		await user.click(screen.getByRole("tab", { name: "Satélite" }));

		const s1Switch = await screen.findByRole("switch", {
			name: "Sentinel-1 (Radar SAR)",
		});
		const s2Switch = screen.getByRole("switch", {
			name: "Sentinel-2 (Óptico)",
		});
		expect(s1Switch).toHaveAttribute("aria-checked", "true");
		expect(s2Switch).toHaveAttribute("aria-checked", "false");

		await user.click(s2Switch);
		expect(useMapLayerVisibilityStore.getState().sentinel2Override).toBe(true);
	});

	it("marks the tab holding hidden layers while keeping the total on the trigger", async () => {
		useMapLayerVisibilityStore.getState().setHydrometryVisible(false);
		useMapLayerVisibilityStore
			.getState()
			.setMarkerTypeVisible("poste-caido", false);
		const user = userEvent.setup();
		renderPanel();

		expect(
			screen.getByRole("button", { name: /Capas \(2 ocultas\)/ }),
		).toBeInTheDocument();
		await user.click(
			screen.getByRole("button", { name: /Capas \(2 ocultas\)/ }),
		);

		expect(
			await screen.findByRole("tab", { name: /Puntos \(1 oculta\)/ }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("tab", { name: /Indicadores \(1 oculta\)/ }),
		).toBeInTheDocument();
	});

	it("toggles a marker type and persists the choice", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));
		const calleSwitch = await screen.findByRole("switch", {
			name: "Calle inundada",
		});
		await user.click(calleSwitch);

		expect(calleSwitch).toHaveAttribute("aria-checked", "false");
		expect(
			useMapLayerVisibilityStore.getState().markerTypes[
				"calle-inundada"
			],
		).toBe(false);

		const raw = window.localStorage.getItem(
			MAP_LAYER_VISIBILITY_STORAGE_KEY,
		);
		expect(raw).toBeTruthy();
		const persisted = JSON.parse(raw ?? "{}") as {
			state: { markerTypes: Record<string, boolean> };
		};
		expect(persisted.state.markerTypes["calle-inundada"]).toBe(false);
	});

	it("toggles hydrometry stations from the Indicadores tab and persists the choice", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));
		await user.click(screen.getByRole("tab", { name: "Indicadores" }));
		const stationsSwitch = await screen.findByRole("switch", {
			name: "Estaciones hidrométricas",
		});
		await user.click(stationsSwitch);

		expect(stationsSwitch).toHaveAttribute("aria-checked", "false");
		expect(
			useMapLayerVisibilityStore.getState().hydrometryStations,
		).toBe(false);

		const raw = window.localStorage.getItem(
			MAP_LAYER_VISIBILITY_STORAGE_KEY,
		);
		expect(raw).toBeTruthy();
		const persisted = JSON.parse(raw ?? "{}") as {
			state: { hydrometryStations: boolean };
		};
		expect(persisted.state.hydrometryStations).toBe(false);
	});

	it("announces hidden layers on the button and resets from the panel", async () => {
		useMapLayerVisibilityStore
			.getState()
			.setMarkerTypeVisible("poste-caido", false);
		const user = userEvent.setup();
		renderPanel();

		const trigger = screen.getByRole("button", {
			name: /Capas \(1 oculta\)/,
		});
		await user.click(trigger);

		const resetButton = await screen.findByRole("button", {
			name: "Restablecer",
		});
		await user.click(resetButton);

		await waitFor(() => {
			expect(
				useMapLayerVisibilityStore.getState().markerTypes[
					"poste-caido"
				],
			).toBe(true);
		});
		expect(
			screen.queryByRole("button", { name: "Restablecer" }),
		).not.toBeInTheDocument();
	});

	it("resets every tab from Restablecer while on the Indicadores tab", async () => {
		useMapLayerVisibilityStore.getState().setHydrometryVisible(false);
		useMapLayerVisibilityStore
			.getState()
			.setMarkerTypeVisible("calle-inundada", false);
		const user = userEvent.setup();
		renderPanel();

		await user.click(
			screen.getByRole("button", { name: /Capas \(2 ocultas\)/ }),
		);
		await user.click(
			await screen.findByRole("tab", { name: /Indicadores \(1 oculta\)/ }),
		);
		await user.click(
			screen.getByRole("button", { name: "Restablecer" }),
		);

		await waitFor(() => {
			expect(
				useMapLayerVisibilityStore.getState().hydrometryStations,
			).toBe(true);
			expect(
				useMapLayerVisibilityStore.getState().markerTypes[
					"calle-inundada"
				],
			).toBe(true);
		});
		expect(
			screen.queryByRole("button", { name: "Restablecer" }),
		).not.toBeInTheDocument();
		expect(
			screen.getByRole("tab", { name: "Indicadores" }),
		).toBeInTheDocument();
	});

	it("downloads the offline map from the panel and confirms when done", async () => {
		const user = userEvent.setup();
		renderPanel();

		await user.click(screen.getByRole("button", { name: "Capas" }));

		expect(screen.getByText("Mapa sin conexión")).toBeInTheDocument();
		await user.click(
			screen.getByRole("button", { name: /Descargar mapa/ }),
		);

		expect(
			await screen.findByText(
				"Mapa guardado: ya podés usarlo sin conexión.",
			),
		).toBeInTheDocument();
		expect(offlineMocks.download).toHaveBeenCalledWith(
			"https://tiles.example.com/clorinda-20261213.pmtiles",
			expect.objectContaining({ signal: expect.any(AbortSignal) }),
		);
	});
});
