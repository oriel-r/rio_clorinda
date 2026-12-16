import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	CLORINDA_CENTER,
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_BOUNDS,
	CLORINDA_MAX_ZOOM,
	CLORINDA_MIN_ZOOM,
	DEFAULT_GLYPHS_URL,
	DEFAULT_SPRITE_BASE_URL,
	type MapRuntimeConfig,
	MapView,
	resetPmtilesProtocolForTests,
	useMapStore,
} from "@/features/map";
import { createAppQueryClient } from "@/lib/query-client";
import { RootLayout } from "@/routes/root-layout";
import { useThemeStore } from "@/stores/theme.store";

const mockState = vi.hoisted(() => {
	type Listener = (event?: unknown) => void;
	const listeners = new Map<string, Set<Listener>>();
	const addedSources = new Map<string, unknown>();
	const addedLayers = new Map<string, unknown>();

	const mapInstance = {
		addControl: vi.fn(),
		on: vi.fn((event: string, fn: Listener) => {
			if (!listeners.has(event)) {
				listeners.set(event, new Set());
			}
			listeners.get(event)?.add(fn);
		}),
		off: vi.fn((event: string, fn: Listener) => {
			listeners.get(event)?.delete(fn);
		}),
		emit(event: string, payload?: unknown) {
			for (const fn of listeners.get(event) ?? []) {
				fn(payload);
			}
		},
		setStyle: vi.fn(),
		getStyle: vi.fn(() => ({
			layers: [
				{ id: "water", type: "fill" },
				{ id: "places_locality", type: "symbol" },
			],
		})),
		getSource: vi.fn((id: string) => addedSources.get(id)),
		addSource: vi.fn((id: string, spec: unknown) => {
			addedSources.set(id, spec);
		}),
		removeSource: vi.fn((id: string) => {
			addedSources.delete(id);
		}),
		getLayer: vi.fn((id: string) => addedLayers.get(id)),
		addLayer: vi.fn((layer: { id: string }) => {
			addedLayers.set(layer.id, layer);
		}),
		removeLayer: vi.fn((id: string) => {
			addedLayers.delete(id);
		}),
		setLayoutProperty: vi.fn(),
		setPaintProperty: vi.fn(),
		queryRenderedFeatures: vi.fn<
			() => Array<{ layer: { id: string }; properties: Record<string, unknown> }>
		>(() => []),
		getCanvas: vi.fn(() => ({ style: { cursor: "" } })),
		project: vi.fn(() => ({ x: 0, y: 0 })),
		getZoom: vi.fn(() => 13.5),
		getBearing: vi.fn(() => 0),
		zoomIn: vi.fn(),
		zoomOut: vi.fn(),
		resetNorth: vi.fn(),
		flyTo: vi.fn(),
		remove: vi.fn(),
	};

	const MapConstructor = vi.fn(function MockMap(options: unknown) {
		void options;
		return mapInstance;
	});
	const AttributionControlConstructor = vi.fn(function MockAttributionControl(
		options: unknown,
	) {
		return { options };
	});
	const addProtocol = vi.fn();
	const removeProtocol = vi.fn();
	const setWorkerUrl = vi.fn();

	return {
		listeners,
		addedSources,
		addedLayers,
		mapInstance,
		MapConstructor,
		AttributionControlConstructor,
		addProtocol,
		removeProtocol,
		setWorkerUrl,
		reset() {
			listeners.clear();
			addedSources.clear();
			addedLayers.clear();
			vi.clearAllMocks();
		},
	};
});

vi.mock("maplibre-gl", () => ({
	default: {
		Map: mockState.MapConstructor,
		AttributionControl: mockState.AttributionControlConstructor,
		addProtocol: mockState.addProtocol,
		removeProtocol: mockState.removeProtocol,
		setWorkerUrl: mockState.setWorkerUrl,
	},
	Map: mockState.MapConstructor,
	AttributionControl: mockState.AttributionControlConstructor,
	addProtocol: mockState.addProtocol,
	removeProtocol: mockState.removeProtocol,
	setWorkerUrl: mockState.setWorkerUrl,
}));

const TEST_CONFIG: MapRuntimeConfig = {
	pmtilesUrl: "https://r2.example.com/clorinda.pmtiles",
	glyphsUrl: DEFAULT_GLYPHS_URL,
	spriteBaseUrl: DEFAULT_SPRITE_BASE_URL,
};

function renderMapPage(config = TEST_CONFIG) {
	const queryClient = createAppQueryClient({
		queries: { retry: false },
	});
	const router = createMemoryRouter(
		[
			{
				path: "/",
				Component: RootLayout,
				children: [
					{
						index: true,
						element: (
							<main className="h-dvh w-full overflow-hidden bg-background text-foreground">
								<MapView config={config} />
							</main>
						),
					},
				],
			},
		],
		{ initialEntries: ["/"] },
	);

	return render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
}

describe("MapView & App", () => {
	beforeEach(() => {
		mockState.reset();
		resetPmtilesProtocolForTests();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		useMapStore.getState().reset();
		useThemeStore.setState({ theme: "system" });
		document.documentElement.className = "";
		document.documentElement.style.colorScheme = "";
	});

	it("initializes MapLibre centered on Clorinda with bounds, Capas control, and icon-only controls", () => {
		renderMapPage();

		expect(
			screen.getByRole("region", { name: "Mapa de Clorinda y zona aledaña" }),
		).toBeInTheDocument();

		expect(mockState.setWorkerUrl).toHaveBeenCalledWith(expect.any(String));
		expect(
			(mockState.setWorkerUrl.mock.calls[0]?.[0] as string).length,
		).toBeGreaterThan(0);
		expect(mockState.addProtocol).toHaveBeenCalledWith(
			"pmtiles",
			expect.any(Function),
		);
		expect(mockState.MapConstructor).toHaveBeenCalledTimes(1);

		const options = mockState.MapConstructor.mock.calls[0]?.[0] as Record<
			string,
			unknown
		>;
		expect(options.center).toEqual([...CLORINDA_CENTER]);
		expect(options.zoom).toBe(CLORINDA_DEFAULT_ZOOM);
		expect(options.minZoom).toBe(CLORINDA_MIN_ZOOM);
		expect(options.maxZoom).toBe(CLORINDA_MAX_ZOOM);
		expect(options.maxBounds).toEqual([
			[...CLORINDA_MAX_BOUNDS[0]],
			[...CLORINDA_MAX_BOUNDS[1]],
		]);
		expect(options.attributionControl).toBe(false);

		expect(mockState.AttributionControlConstructor).toHaveBeenCalledWith({
			compact: true,
		});
		expect(mockState.mapInstance.addControl).toHaveBeenCalledWith(
			expect.anything(),
			"bottom-left",
		);

		// The Capas control is labeled; every other floating control must be
		// icon-only with no visible text labels.
		const buttons = screen.getAllByRole("button");
		expect(buttons).toHaveLength(6);
		const capasButton = screen.getByRole("button", { name: "Capas" });
		expect(capasButton).toHaveTextContent("Capas");
		for (const button of buttons) {
			if (button === capasButton) {
				continue;
			}
			expect(button.textContent?.trim() ?? "").toBe("");
		}
	});

	it("triggers zoom, north orientation, and recenter actions from controls", async () => {
		const user = userEvent.setup();
		renderMapPage();

		await user.click(screen.getByRole("button", { name: "Acercar mapa" }));
		expect(mockState.mapInstance.zoomIn).toHaveBeenCalledTimes(1);

		await user.click(screen.getByRole("button", { name: "Alejar mapa" }));
		expect(mockState.mapInstance.zoomOut).toHaveBeenCalledTimes(1);

		await user.click(screen.getByRole("button", { name: "Orientar al norte" }));
		expect(mockState.mapInstance.resetNorth).toHaveBeenCalledTimes(1);

		await user.click(
			screen.getByRole("button", { name: "Centrar en Clorinda" }),
		);
		expect(mockState.mapInstance.flyTo).toHaveBeenCalledWith(
			expect.objectContaining({
				center: [...CLORINDA_CENTER],
				zoom: CLORINDA_DEFAULT_ZOOM,
				bearing: 0,
				pitch: 0,
			}),
		);
	});

	it("updates .dark class, switches map style on theme change, and re-syncs custom layers", async () => {
		const user = userEvent.setup();
		useMapStore.getState().registerLayer({
			id: "cursos-agua",
			sourceId: "cursos-agua-src",
			source: {
				type: "geojson",
				data: { type: "FeatureCollection", features: [] },
			},
			layers: [
				{
					id: "cursos-agua-line",
					type: "line",
					source: "cursos-agua-src",
				},
			],
		});

		renderMapPage();

		act(() => {
			mockState.mapInstance.emit("style.load");
		});
		expect(mockState.mapInstance.addSource).toHaveBeenCalledWith(
			"cursos-agua-src",
			expect.objectContaining({ type: "geojson" }),
		);
		expect(mockState.mapInstance.addLayer).toHaveBeenCalledWith(
			expect.objectContaining({ id: "cursos-agua-line" }),
			"places_locality",
		);

		await user.click(screen.getByRole("button", { name: "Ajustes" }));
		const lightRadio = await screen.findByRole("radio", { name: "Claro" });
		await user.click(lightRadio);
		expect(useThemeStore.getState().theme).toBe("light");
		expect(document.documentElement.classList.contains("dark")).toBe(false);

		const darkRadio = screen.getByRole("radio", { name: "Oscuro" });
		await user.click(darkRadio);
		expect(useThemeStore.getState().theme).toBe("dark");
		expect(document.documentElement.classList.contains("dark")).toBe(true);
		expect(mockState.mapInstance.setStyle).toHaveBeenCalledWith(
			expect.objectContaining({
				sprite: `${DEFAULT_SPRITE_BASE_URL}/dark`,
			}),
		);

		// Simulate MapLibre resetting runtime sources/layers after setStyle and firing style.load again.
		mockState.addedSources.clear();
		mockState.addedLayers.clear();
		act(() => {
			mockState.mapInstance.emit("style.load");
		});
		expect(mockState.mapInstance.addSource).toHaveBeenCalledTimes(2);
		expect(mockState.mapInstance.addLayer).toHaveBeenCalledTimes(2);
	});

	it("renders cleanly without crashing when VITE_MAP_PMTILES_URL is not configured", () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

		renderMapPage({
			...TEST_CONFIG,
			pmtilesUrl: null,
		});

		expect(mockState.MapConstructor).not.toHaveBeenCalled();
		expect(
			screen.getByRole("status", { name: "Mapa sin configurar" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Ajustes" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Acercar mapa" }),
		).not.toBeInTheDocument();
		expect(warnSpy).toHaveBeenCalledTimes(1);
	});

	it("updates canvas cursor on mousemove over interactive layers and surfaces map error events", async () => {
		const canvas = { style: { cursor: "" } };
		mockState.mapInstance.getCanvas.mockReturnValue(canvas);
		const originalMatchMedia = window.matchMedia;
		window.matchMedia = vi.fn().mockImplementation((query: string) => ({
			matches: query === "(pointer: fine)" ? true : false,
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(() => false),
		}));

		renderMapPage();

		// Empty layers -> resets cursor
		act(() => {
			mockState.mapInstance.emit("mousemove", {
				point: { x: 10, y: 10 },
				lngLat: { lng: CLORINDA_CENTER[0], lat: CLORINDA_CENTER[1] },
			});
		});
		expect(canvas.style.cursor).toBe("");

		// Register interactive layer with circle sublayer
		useMapStore.getState().registerLayer({
			id: "hydrometry-stations",
			sourceId: "hydrometry-src",
			interactive: true,
			source: {
				type: "geojson",
				data: { type: "FeatureCollection", features: [] },
			},
			layers: [
				{
					id: "hydrometry-circles",
					type: "circle",
					source: "hydrometry-src",
				},
			],
		});

		mockState.mapInstance.queryRenderedFeatures.mockReturnValueOnce([
			{ layer: { id: "hydrometry-circles" }, properties: { stationId: "x" } },
		]);
		act(() => {
			mockState.mapInstance.emit("mousemove", {
				point: { x: 20, y: 20 },
				lngLat: { lng: CLORINDA_CENTER[0], lat: CLORINDA_CENTER[1] },
			});
		});
		await vi.waitFor(() => {
			expect(canvas.style.cursor).toBe("pointer");
		});

		mockState.mapInstance.queryRenderedFeatures.mockReturnValueOnce([]);
		act(() => {
			mockState.mapInstance.emit("mousemove", {
				point: { x: 30, y: 30 },
				lngLat: { lng: CLORINDA_CENTER[0], lat: CLORINDA_CENTER[1] },
			});
		});
		await vi.waitFor(() => {
			expect(canvas.style.cursor).toBe("");
		});
		window.matchMedia = originalMatchMedia;

		act(() => {
			mockState.mapInstance.emit("error", {
				error: new Error("Tile load failed"),
			});
		});
		expect(useMapStore.getState().error).toBe("Tile load failed");

		act(() => {
			mockState.mapInstance.emit("error", { error: "non-error" });
		});
		expect(useMapStore.getState().error).toBe("Error al cargar el mapa");
	});
});
