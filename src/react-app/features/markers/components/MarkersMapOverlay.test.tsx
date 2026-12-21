import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMapLayerVisibilityStore, useMapStore } from "@/features/map";
import { useMarkerPlacementStore } from "@/features/markers/marker-placement.store";
import { MARKERS_LAYER_ID } from "@/features/markers/markers.layers";
import {
	ApiClientError,
	createMarker,
	deleteMarker,
	listMarkers,
	moveMarker,
	preflightMarker,
	requestPresignedUploads,
	respondMarkerFollowUp,
	submitMarkerResolution,
	uploadImageToR2,
	verifyHuman,
} from "@/lib/api";
import { MarkersMapOverlay } from "./MarkersMapOverlay";

const processImageFileMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/media/process-image", () => ({
	processImageFile: processImageFileMock,
	ImageProcessingError: class ImageProcessingError extends Error {},
}));

vi.mock("@/features/markers/components/TurnstileWidget", () => ({
	TurnstileWidget: (props: {
		siteKey: string;
		attemptKey?: number;
		onToken: (token: string) => void;
		onFailure?: () => void;
	}) => (
		<div
			data-testid="turnstile-widget"
			data-attempt={String(props.attemptKey ?? 0)}
		>
			<button
				type="button"
				onClick={() => props.onToken(`token-${props.attemptKey ?? 0}`)}
			>
				Resolver verificación
			</button>
		</div>
	),
}));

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

vi.mock("@/lib/api", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/api")>();
	return {
		...actual,
		listMarkers: vi.fn(),
		createMarker: vi.fn(),
		deleteMarker: vi.fn(),
		moveMarker: vi.fn(),
		respondMarkerFollowUp: vi.fn(),
		submitMarkerResolution: vi.fn(),
		requestPresignedUploads: vi.fn(),
		uploadImageToR2: vi.fn(),
		preflightMarker: vi.fn(),
		verifyHuman: vi.fn(),
	};
});

const CREATED_MARKER_ID = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60";
const USER_POSITION = { lng: -57.71, lat: -25.29 };
const TAP_POSITION: [number, number] = [-57.72, -25.3];

let fakeMap: {
	flyTo: ReturnType<typeof vi.fn>;
	getZoom: ReturnType<typeof vi.fn>;
	addImage: ReturnType<typeof vi.fn>;
	hasImage: ReturnType<typeof vi.fn>;
	on: ReturnType<typeof vi.fn>;
	off: ReturnType<typeof vi.fn>;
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

async function startPlacingAndPickType(typeName: RegExp) {
	const user = userEvent.setup();
	await user.click(screen.getByRole("button", { name: "Agregar punto" }));
	const radio = await screen.findByRole("radio", { name: typeName });
	await user.click(radio);
	return user;
}

afterEach(() => {
	vi.useRealTimers();
});

beforeEach(() => {
	vi.clearAllMocks();
	processImageFileMock.mockReset();
	processImageFileMock.mockImplementation(
		async () =>
			new File(["webp-bytes"], "foto.webp", { type: "image/webp" }),
	);
	Object.defineProperty(URL, "createObjectURL", {
		configurable: true,
		value: vi.fn(() => "blob:preview"),
	});
	Object.defineProperty(URL, "revokeObjectURL", {
		configurable: true,
		value: vi.fn(() => {}),
	});
	vi.mocked(listMarkers).mockResolvedValue({ markers: [], pendingModerationCount: 0 });
	vi.mocked(requestPresignedUploads).mockResolvedValue({
		uploads: [
			{
				key: "pending/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.webp",
				url: "https://storage.example/upload?signature=ok",
				method: "PUT",
				contentType: "image/webp",
				expiresAt: "2026-12-15T12:10:00.000Z",
			},
		],
	});
	vi.mocked(uploadImageToR2).mockResolvedValue(undefined);
	vi.mocked(createMarker).mockImplementation(async (input) => ({
		id: CREATED_MARKER_ID,
		type: input.type,
		status: "active",
		moderationStatus: "approved",
		description: input.description ?? null,
		contactPhone: input.contactPhone ?? null,
		donationCategories: input.donationCategories ?? [],
		lng: input.lng,
		lat: input.lat,
		createdAt: "2026-12-14T00:00:00.000Z",
		updatedAt: "2026-12-14T00:00:00.000Z",
		images: [],
		isOwner: false,
		followUpPending: false,
		followUpMuted: false,
		lastConfirmedActiveAt: null,
	}));
	vi.mocked(moveMarker).mockImplementation(async (id, position) => ({
		id,
		type: "calle-inundada",
		status: "active",
		moderationStatus: "approved",
		description: null,
		contactPhone: null,
		donationCategories: [],
		lng: position.lng,
		lat: position.lat,
		createdAt: "2026-12-14T00:00:00.000Z",
		updatedAt: "2026-12-14T00:00:00.000Z",
		images: [],
		isOwner: false,
		followUpPending: false,
		followUpMuted: false,
		lastConfirmedActiveAt: null,
	}));
	vi.mocked(deleteMarker).mockResolvedValue(undefined);
	vi.mocked(preflightMarker).mockResolvedValue({ action: "allow" });
	vi.mocked(verifyHuman).mockResolvedValue({
		verifiedUntil: "2026-12-15T13:00:00.000Z",
	});
	vi.mocked(submitMarkerResolution).mockImplementation(async (id) => ({
		id,
		type: "calle-inundada",
		status: "pending_review",
		moderationStatus: "approved",
		description: null,
		contactPhone: null,
		donationCategories: [],
		lng: -57.7,
		lat: -25.28,
		createdAt: "2026-12-14T00:00:00.000Z",
		updatedAt: "2026-12-14T00:00:00.000Z",
		images: [],
		isOwner: false,
		followUpPending: false,
		followUpMuted: false,
		lastConfirmedActiveAt: null,
	}));
	vi.mocked(respondMarkerFollowUp).mockImplementation(async (id, body) => ({
		id,
		type: "calle-inundada",
		status: "active",
		moderationStatus: "approved",
		description: null,
		contactPhone: null,
		donationCategories: [],
		lng: -57.7,
		lat: -25.28,
		createdAt: "2026-12-14T00:00:00.000Z",
		updatedAt: "2026-12-14T00:00:00.000Z",
		images: [],
		isOwner: true,
		followUpPending: false,
		followUpMuted: body.action === "mute",
		lastConfirmedActiveAt:
			body.action === "still_active" ? "2026-12-15T12:00:00.000Z" : null,
	}));

	fakeMap = {
		flyTo: vi.fn(),
		getZoom: vi.fn(() => 13.5),
		addImage: vi.fn(),
		hasImage: vi.fn(() => false),
		on: vi.fn(),
		off: vi.fn(),
	};
	useMapStore.getState().reset();
	window.localStorage.clear();
	useMapLayerVisibilityStore.getState().resetLayerVisibility();
	useMapStore.setState({
		map: fakeMap as unknown as MapLibreMap,
	});
	useMarkerPlacementStore.setState({
		isPlacing: false,
		draft: null,
		isLocatingUserLocation: false,
		locationError: null,
		locateNonce: 0,
	});
});

describe("MarkersMapOverlay typed draft creation", () => {
	it("registers marker icon images on the map and again on style load", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		mockGeolocationSuccess(USER_POSITION);
		renderOverlay();

		await waitFor(() => {
			expect(fakeMap.hasImage).toHaveBeenCalledWith(
				"marker-icon-calle-inundada",
			);
		});
		const styleLoadCall = vi
			.mocked(fakeMap.on)
			.mock.calls.find(([event]) => event === "style.load");
		expect(styleLoadCall).toBeTruthy();

		const before = vi
			.mocked(fakeMap.hasImage)
			.mock.calls.filter(([id]) => id === "marker-icon-calle-inundada").length;
		act(() => {
			(styleLoadCall?.[1] as () => void)();
		});
		await waitFor(() => {
			const after = vi
				.mocked(fakeMap.hasImage)
				.mock.calls.filter(([id]) => id === "marker-icon-calle-inundada")
				.length;
			expect(after).toBeGreaterThan(before);
		});
		warn.mockRestore();
	});


	it("shows the type picker without creating anything or locating yet", async () => {
		const getCurrentPosition = mockGeolocationSuccess(USER_POSITION);
		const user = userEvent.setup();
		renderOverlay();

		await user.click(screen.getByRole("button", { name: "Agregar punto" }));

		expect(
			await screen.findByRole("heading", { name: "¿Qué querés marcar?" }),
		).toBeInTheDocument();
		expect(getCurrentPosition).not.toHaveBeenCalled();
		expect(createMarker).not.toHaveBeenCalled();
		expect(useMarkerPlacementStore.getState().draft).toBeNull();
	});

	it("shows the location hint as a top toast and hides it after 10 seconds", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		mockGeolocationSuccess(USER_POSITION);
		renderOverlay();

		fireEvent.click(screen.getByRole("button", { name: "Agregar punto" }));
		fireEvent.click(screen.getByRole("radio", { name: /Calle inundada/ }));
		await act(async () => {});

		const toast = screen.getByTestId("marker-placement-toast");
		expect(toast).toHaveTextContent(
			"Ubicación lista · tocá el mapa para mover el punto",
		);
		expect(toast).toHaveAttribute("role", "status");
		expect(toast.closest('[role="dialog"]')).toBeNull();
		expect(toast.parentElement).toHaveClass("top-3", "items-center");

		act(() => {
			vi.advanceTimersByTime(9_999);
		});
		expect(screen.getByTestId("marker-placement-toast")).toBeInTheDocument();

		act(() => {
			vi.advanceTimersByTime(1);
		});
		expect(
			screen.queryByTestId("marker-placement-toast"),
		).not.toBeInTheDocument();
	});

	it("announces location errors in the top toast and clears it when going back", async () => {
		mockGeolocationError(1);
		renderOverlay();
		const user = await startPlacingAndPickType(/Árbol caído/);

		const toast = await screen.findByTestId("marker-placement-toast");
		expect(toast).toHaveAttribute("role", "alert");
		expect(toast).toHaveTextContent(/Permiso de ubicación denegado/);
		expect(
			screen.queryByTestId("marker-save-attempt-notice"),
		).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Cambiar" }));
		expect(
			screen.queryByTestId("marker-placement-toast"),
		).not.toBeInTheDocument();
	});

	it("creates at the GPS draft only after saving, with trimmed description", async () => {
		mockGeolocationSuccess(USER_POSITION);
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});
		expect(createMarker).not.toHaveBeenCalled();
		expect(fakeMap.flyTo).toHaveBeenCalledWith({
			center: [USER_POSITION.lng, USER_POSITION.lat],
			zoom: 16,
			duration: 600,
		});

		await user.type(
			screen.getByLabelText(/Descripción breve/),
			"  Agua alta  ",
		);
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledTimes(1);
			expect(createMarker).toHaveBeenCalledWith({
				...USER_POSITION,
				type: "calle-inundada",
				description: "Agua alta",
			});
		});
		await waitFor(() => {
			expect(useMapStore.getState().selectedFeature).toMatchObject({
				layerId: MARKERS_LAYER_ID,
				properties: { markerId: CREATED_MARKER_ID },
			});
		});
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);
		expect(useMarkerPlacementStore.getState().draft).toBeNull();
	});

	it("announces pending moderation instead of opening the marker drawer", async () => {
		mockGeolocationSuccess(USER_POSITION);
		vi.mocked(createMarker).mockResolvedValueOnce({
			id: CREATED_MARKER_ID,
			type: "calle-inundada",
			status: "active",
			moderationStatus: "pending",
			description: null,
			contactPhone: null,
			donationCategories: [],
			lng: USER_POSITION.lng,
			lat: USER_POSITION.lat,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
			images: [],
			isOwner: false,
			followUpPending: false,
			followUpMuted: false,
			lastConfirmedActiveAt: null,
		});
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		expect(await screen.findByText(/en verificación/)).toBeInTheDocument();
		expect(useMapStore.getState().selectedFeature).toBeNull();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);
		expect(useMarkerPlacementStore.getState().draft).toBeNull();
	});

	it("saves without a description when the field is left blank", async () => {
		mockGeolocationSuccess(USER_POSITION);
		renderOverlay();
		const user = await startPlacingAndPickType(/Punto de donaciones/);

		await waitFor(() => {
			expect(
				screen.getByRole("button", { name: "Guardar punto" }),
			).toBeEnabled();
		});
		await user.type(
			screen.getByLabelText(/Teléfono de contacto/),
			"3718 562269",
		);
		await user.click(screen.getByLabelText("Alimentos"));
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledWith({
				...USER_POSITION,
				type: "punto-de-donaciones",
				description: undefined,
				contactPhone: "+543718562269",
				donationCategories: ["alimentos"],
			});
		});
	});

	it("falls back to tapping the map when permission is denied", async () => {
		mockGeolocationError(1);
		renderOverlay();
		const user = await startPlacingAndPickType(/Árbol caído/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().locationError).toMatch(
				/Permiso de ubicación denegado/,
			);
		});
		expect(
			screen.queryByTestId("marker-save-attempt-notice"),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Usar mi ubicación" }),
		).not.toBeInTheDocument();
		expect(createMarker).not.toHaveBeenCalled();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);

		const save = screen.getByRole("button", { name: "Guardar punto" });
		expect(save).toBeEnabled();
		await user.click(save);

		const notice = await screen.findByTestId("marker-save-attempt-notice");
		expect(notice).toHaveAttribute("role", "alert");
		expect(notice).toHaveTextContent(
			"Permiso de ubicación denegado. Tocá el mapa para ubicar el marcador.",
		);
		expect(notice.closest('[role="dialog"]')).toBeNull();
		expect(notice.parentElement).toHaveClass("top-3", "items-center");
		expect(createMarker).not.toHaveBeenCalled();

		tapMapAt(TAP_POSITION);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft).toMatchObject({
				type: "arbol-caido",
				position: { lng: TAP_POSITION[0], lat: TAP_POSITION[1] },
				positionSource: "map",
			});
		});
		await waitFor(() => {
			expect(
				screen.queryByTestId("marker-save-attempt-notice"),
			).not.toBeInTheDocument();
		});
		expect(createMarker).not.toHaveBeenCalled();

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledWith({
				lng: TAP_POSITION[0],
				lat: TAP_POSITION[1],
				type: "arbol-caido",
				description: undefined,
			});
		});
		expect(fakeMap.flyTo).not.toHaveBeenCalled();
	});

	it("falls back to tapping the map when the user is outside the marker bounds", async () => {
		mockGeolocationSuccess({ lng: 0, lat: 0 });
		renderOverlay();
		const user = await startPlacingAndPickType(/Poste caído/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().locationError).toMatch(
				/fuera de la zona del mapa/,
			);
		});
		expect(
			screen.queryByTestId("marker-save-attempt-notice"),
		).not.toBeInTheDocument();
		expect(createMarker).not.toHaveBeenCalled();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);

		await user.click(
			screen.getByRole("button", { name: "Guardar punto" }),
		);

		expect(
			await screen.findByTestId("marker-save-attempt-notice"),
		).toHaveTextContent(/fuera de la zona del mapa/);
		expect(createMarker).not.toHaveBeenCalled();
	});

	it("ignores a late GPS fix after the map was tapped, keeping the tapped draft", async () => {
		const geolocation = mockDeferredGeolocation();
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);

		expect(screen.getByRole("status")).toHaveTextContent(
			"Obteniendo tu ubicación…",
		);
		tapMapAt(TAP_POSITION);

		act(() => {
			geolocation.succeed(USER_POSITION);
		});
		await act(async () => {});

		expect(useMarkerPlacementStore.getState().draft?.position).toEqual({
			lng: TAP_POSITION[0],
			lat: TAP_POSITION[1],
		});

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledTimes(1);
			expect(createMarker).toHaveBeenCalledWith({
				lng: TAP_POSITION[0],
				lat: TAP_POSITION[1],
				type: "calle-inundada",
				description: undefined,
			});
		});
		expect(fakeMap.flyTo).not.toHaveBeenCalled();
	});

	it("does not create a marker when cancelled while locating", async () => {
		const geolocation = mockDeferredGeolocation();
		renderOverlay();
		await startPlacingAndPickType(/Calle inundada/);

		const user = userEvent.setup();
		await user.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);
		expect(useMarkerPlacementStore.getState().draft).toBeNull();

		act(() => {
			geolocation.succeed(USER_POSITION);
		});
		await act(async () => {});

		expect(createMarker).not.toHaveBeenCalled();
	});

	it("keeps the draft and description when saving fails, then retries", async () => {
		mockGeolocationSuccess(USER_POSITION);
		vi.mocked(createMarker)
			.mockRejectedValueOnce(new Error("Sin conexión"))
			.mockImplementation(async (input) => ({
				id: CREATED_MARKER_ID,
				type: input.type,
				status: "active",
				moderationStatus: "approved",
				description: input.description ?? null,
				contactPhone: input.contactPhone ?? null,
				donationCategories: input.donationCategories ?? [],
				lng: input.lng,
				lat: input.lat,
				createdAt: "2026-12-14T00:00:00.000Z",
				updatedAt: "2026-12-14T00:00:00.000Z",
				images: [],
				isOwner: false,
				followUpPending: false,
				followUpMuted: false,
				lastConfirmedActiveAt: null,
			}));
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);

		await waitFor(() => {
			expect(
				screen.getByRole("button", { name: "Guardar punto" }),
			).toBeEnabled();
		});
		await user.type(screen.getByLabelText(/Descripción breve/), "Agua alta");
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		expect(await screen.findByText("Sin conexión")).toBeInTheDocument();
		expect(useMarkerPlacementStore.getState().draft).toMatchObject({
			type: "calle-inundada",
			position: USER_POSITION,
		});
		expect(screen.getByLabelText(/Descripción breve/)).toHaveValue("Agua alta");

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledTimes(2);
		});
		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().isPlacing).toBe(false);
		});
	});

	it("uploads a gallery photo before creating the marker with its pending key", async () => {
		mockGeolocationSuccess(USER_POSITION);
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "calle.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto agregada al marcador");

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		await waitFor(() => {
			expect(requestPresignedUploads).toHaveBeenCalledWith([
				{ contentType: "image/webp", sizeBytes: "webp-bytes".length },
			]);
			expect(uploadImageToR2).toHaveBeenCalledTimes(1);
			expect(createMarker).toHaveBeenCalledWith({
				...USER_POSITION,
				type: "calle-inundada",
				description: undefined,
				images: [
					{
						key: "pending/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.webp",
						contentType: "image/webp",
					},
				],
			});
		});
	});

	it("goes back to the type picker from a draft without creating", async () => {
		mockGeolocationSuccess(USER_POSITION);
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});
		await user.click(screen.getByRole("button", { name: "Cambiar" }));

		expect(
			await screen.findByRole("heading", { name: "¿Qué querés marcar?" }),
		).toBeInTheDocument();
		expect(useMarkerPlacementStore.getState().draft).toBeNull();
		expect(createMarker).not.toHaveBeenCalled();
	});

	it("excludes markers of hidden types from the GeoJSON layer data", async () => {
		vi.mocked(listMarkers).mockResolvedValue({
			pendingModerationCount: 0,
			markers: [
				{
					id: CREATED_MARKER_ID,
					type: "calle-inundada",
					status: "active",
					moderationStatus: "approved",
					description: null,
					contactPhone: null,
					donationCategories: [],
					lng: -57.7,
					lat: -25.28,
					createdAt: "2026-12-14T00:00:00.000Z",
					updatedAt: "2026-12-14T00:00:00.000Z",
					images: [],
					isOwner: false,
					followUpPending: false,
					followUpMuted: false,
					lastConfirmedActiveAt: null,
				},
				{
					id: "arbol-marker-id",
					type: "arbol-caido",
					status: "active",
					moderationStatus: "approved",
					description: null,
					contactPhone: null,
					donationCategories: [],
					lng: -57.72,
					lat: -25.3,
					createdAt: "2026-12-14T00:00:00.000Z",
					updatedAt: "2026-12-14T00:00:00.000Z",
					images: [],
					isOwner: false,
					followUpPending: false,
					followUpMuted: false,
					lastConfirmedActiveAt: null,
				},
			],
		});
		renderOverlay();

		const readFeatureIds = () => {
			const source = useMapStore.getState().layers[MARKERS_LAYER_ID]
				?.source;
			if (!source || source.type !== "geojson") {
				return [];
			}
			const data = source.data as { features?: Array<{ id?: unknown }> };
			return (data.features ?? []).map((feature) => feature.id);
		};

		await waitFor(() => {
			expect(readFeatureIds()).toHaveLength(2);
		});

		act(() => {
			useMapLayerVisibilityStore
				.getState()
				.setMarkerTypeVisible("arbol-caido", false);
		});

		await waitFor(() => {
			expect(readFeatureIds()).toEqual([CREATED_MARKER_ID]);
		});
	});

	it("clears the selected marker when its type becomes hidden", async () => {
		vi.mocked(listMarkers).mockResolvedValue({
			pendingModerationCount: 0,
			markers: [
				{
					id: CREATED_MARKER_ID,
					type: "calle-inundada",
					status: "active",
					moderationStatus: "approved",
					description: null,
					contactPhone: null,
					donationCategories: [],
					lng: -57.7,
					lat: -25.28,
					createdAt: "2026-12-14T00:00:00.000Z",
					updatedAt: "2026-12-14T00:00:00.000Z",
					images: [],
					isOwner: false,
					followUpPending: false,
					followUpMuted: false,
					lastConfirmedActiveAt: null,
				},
			],
		});
		renderOverlay();

		await waitFor(() => {
			expect(
				useMapStore.getState().layers[MARKERS_LAYER_ID],
			).toBeDefined();
		});

		act(() => {
			useMapStore.getState().setSelectedFeature({
				layerId: MARKERS_LAYER_ID,
				mapLayerId: "markers-circles",
				lngLat: [-57.7, -25.28],
				properties: { markerId: CREATED_MARKER_ID },
				featureId: CREATED_MARKER_ID,
			});
		});
		expect(useMapStore.getState().selectedFeature).not.toBeNull();

		act(() => {
			useMapLayerVisibilityStore
				.getState()
				.setMarkerTypeVisible("calle-inundada", false);
		});

		await waitFor(() => {
			expect(useMapStore.getState().selectedFeature).toBeNull();
		});
	});

	it("keeps the placement draft visible even when its type is hidden, and shows the type again after saving", async () => {
		mockGeolocationSuccess(USER_POSITION);
		useMapLayerVisibilityStore
			.getState()
			.setMarkerTypeVisible("calle-inundada", false);
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});

		const source = useMapStore.getState().layers[MARKERS_LAYER_ID]?.source;
		if (!source || source.type !== "geojson") {
			throw new Error("expected geojson markers source");
		}
		const data = source.data as { features?: Array<{ id?: unknown }> };
		expect((data.features ?? []).map((feature) => feature.id)).toContain(
			"__marker-draft__",
		);

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledTimes(1);
			expect(
				useMapLayerVisibilityStore.getState().markerTypes[
					"calle-inundada"
				],
			).toBe(true);
		});
	});
});

describe("MarkersMapOverlay human verification and write limits", () => {
	it("asks for verification when preflight requires a captcha and retries after solving it", async () => {
		mockGeolocationSuccess(USER_POSITION);
		vi.mocked(preflightMarker).mockResolvedValue({ action: "captcha" });
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);
		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});

		await user.type(screen.getByLabelText(/Descripción breve/), "Agua alta");
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		expect(
			await screen.findByText("Verificá que sos una persona para continuar."),
		).toBeInTheDocument();
		expect(createMarker).not.toHaveBeenCalled();
		expect(screen.getByLabelText(/Descripción breve/)).toBeDisabled();
		expect(screen.getByTestId("turnstile-widget")).toHaveAttribute(
			"data-attempt",
			"0",
		);

		await user.click(
			screen.getByRole("button", { name: "Resolver verificación" }),
		);
		await waitFor(() => {
			expect(verifyHuman).toHaveBeenCalledWith("token-0");
		});
		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledTimes(1);
		});
		expect(preflightMarker).toHaveBeenCalledTimes(1);
		expect(createMarker).toHaveBeenCalledWith(
			expect.objectContaining({
				description: "Agua alta",
			}),
		);
	});

	it("remounts the widget after captcha_failed and allows another attempt", async () => {
		mockGeolocationSuccess(USER_POSITION);
		vi.mocked(preflightMarker).mockResolvedValue({ action: "captcha" });
		vi.mocked(verifyHuman).mockRejectedValueOnce(
			new ApiClientError("No pudimos verificar que sos una persona.", {
				status: 400,
				code: "captcha_failed",
			}),
		);
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);
		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		await screen.findByText("Verificá que sos una persona para continuar.");

		await user.click(
			screen.getByRole("button", { name: "Resolver verificación" }),
		);
		expect(
			await screen.findByText("No pudimos verificar que sos una persona."),
		).toBeInTheDocument();
		await waitFor(() => {
			expect(screen.getByTestId("turnstile-widget")).toHaveAttribute(
				"data-attempt",
				"1",
			);
		});
		expect(createMarker).not.toHaveBeenCalled();

		await user.click(
			screen.getByRole("button", { name: "Resolver verificación" }),
		);
		await waitFor(() => {
			expect(verifyHuman).toHaveBeenLastCalledWith("token-1");
		});
		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledTimes(1);
		});
	});

	it("shows the retry wait and avoids uploading when preflight reports a hard limit", async () => {
		mockGeolocationSuccess(USER_POSITION);
		vi.mocked(preflightMarker).mockResolvedValue({
			action: "limit",
			retryAfterSeconds: 120,
		});
		renderOverlay();
		const user = await startPlacingAndPickType(/Calle inundada/);
		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "calle.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto agregada al marcador");

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		expect(await screen.findByText(/Esperá 2 min/)).toBeInTheDocument();
		expect(requestPresignedUploads).not.toHaveBeenCalled();
		expect(createMarker).not.toHaveBeenCalled();
		expect(useMarkerPlacementStore.getState().isPlacing).toBe(true);
	});

	it("preserves donation phone and categories across a Turnstile retry", async () => {
		mockGeolocationSuccess(USER_POSITION);
		vi.mocked(preflightMarker).mockResolvedValueOnce({ action: "captcha" });
		renderOverlay();
		const user = await startPlacingAndPickType(/Punto de donaciones/);

		await waitFor(() => {
			expect(useMarkerPlacementStore.getState().draft?.position).toEqual(
				USER_POSITION,
			);
		});

		await user.type(
			screen.getByLabelText(/Teléfono de contacto/),
			"03718 15-562269",
		);
		await user.click(screen.getByLabelText("Alimentos"));
		await user.click(screen.getByLabelText("Ropa y calzado"));
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));

		await user.click(
			await screen.findByRole("button", { name: "Resolver verificación" }),
		);

		await waitFor(() => {
			expect(createMarker).toHaveBeenCalledWith({
				lng: USER_POSITION.lng,
				lat: USER_POSITION.lat,
				type: "punto-de-donaciones",
				description: undefined,
				contactPhone: "+5493718562269",
				donationCategories: ["alimentos", "ropa-y-calzado"],
				images: undefined,
			});
		});
	});
});

describe("MarkersMapOverlay resolution review flow", () => {
	it("submits a resolution photo, keeps the marker on the map, and shows En revisión", async () => {
		const activeMarker = {
			id: CREATED_MARKER_ID,
			type: "calle-inundada" as const,
			status: "active" as const,
			moderationStatus: "approved" as const,
			description: null,
			contactPhone: null,
			donationCategories: [],
			lng: -57.7,
			lat: -25.28,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
			images: [],
			isOwner: false,
			followUpPending: false,
			followUpMuted: false,
			lastConfirmedActiveAt: null,
		};
		let markerState: Omit<typeof activeMarker, "status"> & {
			status: "active" | "pending_review";
		} = activeMarker;
		vi.mocked(listMarkers).mockImplementation(async () => ({
			pendingModerationCount: 0,
			markers: [markerState],
		}));
		vi.mocked(submitMarkerResolution).mockImplementation(async () => {
			markerState = { ...activeMarker, status: "pending_review" };
			return markerState;
		});
		renderOverlay();
		const user = userEvent.setup();

		await waitFor(() => {
			expect(useMapStore.getState().layers[MARKERS_LAYER_ID]).toBeDefined();
		});
		act(() => {
			useMapStore.getState().setSelectedFeature({
				layerId: MARKERS_LAYER_ID,
				mapLayerId: "markers-circles",
				lngLat: [-57.7, -25.28],
				properties: { markerId: CREATED_MARKER_ID },
				featureId: CREATED_MARKER_ID,
			});
		});

		await user.click(
			await screen.findByRole("button", { name: "Marcar como solucionado" }),
		);
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "solucion.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto de solución");

		await user.click(screen.getByRole("button", { name: "Enviar a revisión" }));

		await waitFor(() => {
			expect(submitMarkerResolution).toHaveBeenCalledWith(CREATED_MARKER_ID, {
				image: {
					key: "pending/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.webp",
					contentType: "image/webp",
				},
			});
		});
		expect(await screen.findByText("En revisión")).toBeInTheDocument();
		const source = useMapStore.getState().layers[MARKERS_LAYER_ID]?.source;
		if (!source || source.type !== "geojson") {
			throw new Error("expected geojson markers source");
		}
		const data = source.data as { features?: Array<{ id?: unknown }> };
		expect((data.features ?? []).map((feature) => feature.id)).toContain(
			CREATED_MARKER_ID,
		);
	});

	it("prompts for Turnstile verification on captcha_required during resolution and retries", async () => {
		const activeMarker = {
			id: CREATED_MARKER_ID,
			type: "calle-inundada" as const,
			status: "active" as const,
			moderationStatus: "approved" as const,
			description: null,
			contactPhone: null,
			donationCategories: [],
			lng: -57.7,
			lat: -25.28,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
			images: [],
			isOwner: false,
			followUpPending: false,
			followUpMuted: false,
			lastConfirmedActiveAt: null,
		};
		let markerState: Omit<typeof activeMarker, "status"> & {
			status: "active" | "pending_review";
		} = activeMarker;
		vi.mocked(listMarkers).mockImplementation(async () => ({
			pendingModerationCount: 0,
			markers: [markerState],
		}));
		vi.mocked(submitMarkerResolution)
			.mockRejectedValueOnce(
				new ApiClientError("Necesitamos verificarte", {
					status: 403,
					code: "captcha_required",
				}),
			)
			.mockImplementationOnce(async () => {
				markerState = { ...activeMarker, status: "pending_review" };
				return markerState;
			});
		renderOverlay();
		const user = userEvent.setup();

		await waitFor(() => {
			expect(useMapStore.getState().layers[MARKERS_LAYER_ID]).toBeDefined();
		});
		act(() => {
			useMapStore.getState().setSelectedFeature({
				layerId: MARKERS_LAYER_ID,
				mapLayerId: "markers-circles",
				lngLat: [-57.7, -25.28],
				properties: { markerId: CREATED_MARKER_ID },
				featureId: CREATED_MARKER_ID,
			});
		});

		await user.click(
			await screen.findByRole("button", { name: "Marcar como solucionado" }),
		);
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "solucion.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto de solución");

		await user.click(screen.getByRole("button", { name: "Enviar a revisión" }));
		expect(
			await screen.findByText("Verificá que sos una persona para continuar."),
		).toBeInTheDocument();

		await user.click(
			screen.getByRole("button", { name: "Resolver verificación" }),
		);
		await waitFor(() => {
			expect(verifyHuman).toHaveBeenCalledWith("token-0");
			expect(submitMarkerResolution).toHaveBeenCalledTimes(2);
		});
		expect(await screen.findByText("En revisión")).toBeInTheDocument();
	});
});
