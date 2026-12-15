import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Map as MapLibreMap } from "maplibre-gl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMapStore } from "@/features/map";
import { useMarkerPlacementStore } from "@/features/markers/marker-placement.store";
import { MARKERS_LAYER_ID } from "@/features/markers/markers.layers";
import {
	createMarker,
	deleteMarker,
	listMarkers,
	moveMarker,
} from "@/lib/api";
import { MarkersMapOverlay } from "./MarkersMapOverlay";

vi.mock("maplibre-gl", () => ({
	Marker: class {
		setLngLat() {
			return this;
		}
		addTo() {
			return this;
		}
		on() {
			return this;
		}
		remove() {}
		getLngLat() {
			return { lng: -57.71, lat: -25.29 };
		}
	},
}));

vi.mock("@/lib/api", () => ({
	listMarkers: vi.fn(),
	createMarker: vi.fn(),
	moveMarker: vi.fn(),
	deleteMarker: vi.fn(),
}));

const CREATED_MARKER_ID = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60";
const USER_POSITION = { lng: -57.71, lat: -25.29 };
const TAP_POSITION: [number, number] = [-57.72, -25.3];

let fakeMap: {
	flyTo: ReturnType<typeof vi.fn>;
	getZoom: ReturnType<typeof vi.fn>;
};

function buildPosition(lng: number, lat: number): GeolocationPosition {
	return {
		coords: {
			latitude: lat,
			longitude: lng,
			accuracy: 5,
			altitude: null,
			altitudeAccuracy: null,
			heading: null,
			speed: null,
		},
		timestamp: 0,
	} as GeolocationPosition;
}

function installGeolocation(getCurrentPosition: unknown) {
	Object.defineProperty(window.navigator, "geolocation", {
		value: { getCurrentPosition },
		configurable: true,
	});
}

function mockGeolocationSuccess(position: { lng: number; lat: number }) {
	const getCurrentPosition = vi.fn((success: PositionCallback) => {
		success(buildPosition(position.lng, position.lat));
	});
	installGeolocation(getCurrentPosition);
	return getCurrentPosition;
}

function mockGeolocationError(code: number) {
	const getCurrentPosition = vi.fn(
		(
			_success: PositionCallback,
			error?: PositionErrorCallback,
		) => {
			error?.({ code, message: `error ${code}` } as GeolocationPositionError);
		},
	);
	installGeolocation(getCurrentPosition);
	return getCurrentPosition;
}

function mockDeferredGeolocation() {
	let successCallback: PositionCallback | undefined;
	const getCurrentPosition = vi.fn((success: PositionCallback) => {
		successCallback = success;
	});
	installGeolocation(getCurrentPosition);
	return {
		getCurrentPosition,
		succeed: (position: { lng: number; lat: number }) => {
			successCallback?.(buildPosition(position.lng, position.lat));
		},
	};
}

function renderOverlay() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	return render(
		<QueryClientProvider client={queryClient}>
			<MarkersMapOverlay />
		</QueryClientProvider>,
	);
}

function tapMapAt(lngLat: [number, number]) {
	act(() => {
		useMapStore.getState().mapClickInterceptor?.(lngLat);
	});
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(listMarkers).mockResolvedValue({ markers: [] });
	vi.mocked(createMarker).mockImplementation(async (position) => ({
		id: CREATED_MARKER_ID,
		lng: position.lng,
		lat: position.lat,
		createdAt: "2026-12-14T00:00:00.000Z",
		updatedAt: "2026-12-14T00:00:00.000Z",
	}));
	vi.mocked(moveMarker).mockImplementation(async (id, position) => ({
		id,
		lng: position.lng,
		lat: position.lat,
		createdAt: "2026-12-14T00:00:00.000Z",
		updatedAt: "2026-12-14T00:00:00.000Z",
	}));
	vi.mocked(deleteMarker).mockResolvedValue(undefined);

	fakeMap = {
		flyTo: vi.fn(),
		getZoom: vi.fn(() => 13.5),
	};
	useMapStore.getState().reset();
	useMapStore.setState({
		map: fakeMap as unknown as MapLibreMap,
	});
	useMarkerPlacementStore.setState({
		isPlacing: false,
		isLocatingUserLocation: false,
		locationError: null,
	});
});

describe("MarkersMapOverlay user location placement", () => {
	it("creates the marker at the user location, centers the map and selects it", async () => {
		const getCurrentPosition = mockGeolocationSuccess(USER_POSITION);
		const user = userEvent.setup();
		renderOverlay();

		await user.click(
			screen.getByRole("button", { name: "Agregar marcador" }),
		);

		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledWith(USER_POSITION);
		});
		expect(getCurrentPosition).toHaveBeenCalledTimes(1);
		await waitFor(() => {
			expect(useMapStore.getState().selectedFeature).toMatchObject({
				layerId: MARKERS_LAYER_ID,
				properties: { markerId: CREATED_MARKER_ID },
			});
		});
		expect(fakeMap.flyTo).toHaveBeenCalledWith({
			center: [USER_POSITION.lng, USER_POSITION.lat],
			zoom: 16,
			duration: 600,
		});
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);
	});

	it("falls back to tapping the map when permission is denied", async () => {
		mockGeolocationError(1);
		const user = userEvent.setup();
		renderOverlay();

		await user.click(
			screen.getByRole("button", { name: "Agregar marcador" }),
		);

		expect(
			await screen.findByText(/Permiso de ubicación denegado/),
		).toBeInTheDocument();
		expect(createMarker).not.toHaveBeenCalled();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);
		expect(screen.getByRole("status")).toHaveTextContent(
			"Tocá el mapa para ubicar el marcador",
		);

		tapMapAt(TAP_POSITION);

		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledWith({
				lng: TAP_POSITION[0],
				lat: TAP_POSITION[1],
			});
		});
		await waitFor(() => {
			expect(useMapStore.getState().selectedFeature).toMatchObject({
				properties: { markerId: CREATED_MARKER_ID },
			});
		});
		expect(fakeMap.flyTo).not.toHaveBeenCalled();
	});

	it("falls back to tapping the map when the user is outside the marker bounds", async () => {
		mockGeolocationSuccess({ lng: 0, lat: 0 });
		const user = userEvent.setup();
		renderOverlay();

		await user.click(
			screen.getByRole("button", { name: "Agregar marcador" }),
		);

		expect(
			await screen.findByText(/fuera de la zona del mapa/),
		).toBeInTheDocument();
		expect(createMarker).not.toHaveBeenCalled();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);
	});

	it("does not create a marker when placement is cancelled while locating", async () => {
		const geolocation = mockDeferredGeolocation();
		const user = userEvent.setup();
		renderOverlay();

		await user.click(
			screen.getByRole("button", { name: "Agregar marcador" }),
		);
		expect(screen.getByRole("status")).toHaveTextContent(
			"Obteniendo tu ubicación…",
		);

		await user.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);

		act(() => {
			geolocation.succeed(USER_POSITION);
		});
		await act(async () => {});

		expect(createMarker).not.toHaveBeenCalled();
	});

	it("creates only once when the map is tapped while locating", async () => {
		const geolocation = mockDeferredGeolocation();
		const user = userEvent.setup();
		renderOverlay();

		await user.click(
			screen.getByRole("button", { name: "Agregar marcador" }),
		);
		tapMapAt(TAP_POSITION);

		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledTimes(1);
			expect(createMarker).toHaveBeenCalledWith({
				lng: TAP_POSITION[0],
				lat: TAP_POSITION[1],
			});
		});

		act(() => {
			geolocation.succeed(USER_POSITION);
		});
		await act(async () => {});

		expect(createMarker).toHaveBeenCalledTimes(1);
	});
});
