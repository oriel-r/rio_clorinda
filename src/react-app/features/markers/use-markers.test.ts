import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	ApiClientError,
	createMarker,
	preflightMarker,
	requestPresignedUploads,
	submitMarkerResolution,
	uploadImageToR2,
	verifyHuman,
} from "@/lib/api";
import {
	CaptchaRequiredError,
	MARKERS_QUERY_KEY,
	useCreateMarker,
	useSubmitMarkerResolution,
	WriteLimitError,
} from "./use-markers";
import type { MarkerListResponse } from "../../../shared/markers";

vi.mock("@/lib/api", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/api")>();
	return {
		...actual,
		listMarkers: vi.fn(),
		createMarker: vi.fn(),
		deleteMarker: vi.fn(),
		moveMarker: vi.fn(),
		submitMarkerResolution: vi.fn(),
		requestPresignedUploads: vi.fn(),
		uploadImageToR2: vi.fn(),
		preflightMarker: vi.fn(),
		verifyHuman: vi.fn(),
	};
});

const PENDING_KEY = "pending/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.webp";
const CREATED = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f61",
	type: "calle-inundada" as const,
	status: "active" as const,
	moderationStatus: "approved" as const,
	description: null,
	contactPhone: null,
	donationCategories: [],
	lng: -57.71,
	lat: -25.29,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
	images: [],
	isOwner: true,
	followUpPending: false,
	followUpMuted: false,
	lastConfirmedActiveAt: null,
};

function renderCreateMarker() {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: { retry: false },
			mutations: { retry: false },
		},
	});
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	return renderHook(() => useCreateMarker(), { wrapper });
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(createMarker).mockResolvedValue(CREATED);
	vi.mocked(requestPresignedUploads).mockResolvedValue({
		uploads: [
			{
				key: PENDING_KEY,
				url: "https://storage.example/upload?signature=ok",
				method: "PUT",
				contentType: "image/webp",
				expiresAt: "2026-12-15T12:10:00.000Z",
			},
		],
	});
	vi.mocked(uploadImageToR2).mockResolvedValue(undefined);
	vi.mocked(preflightMarker).mockResolvedValue({ action: "allow" });
	vi.mocked(verifyHuman).mockResolvedValue({
		verifiedUntil: "2026-12-15T13:00:00.000Z",
	});
});

describe("useCreateMarker human verification", () => {
	it("stops before uploading when the preflight asks for a human check", async () => {
		vi.mocked(preflightMarker).mockResolvedValue({ action: "captcha" });
		const { result } = renderCreateMarker();
		const photo = new File(["webp-bytes"], "foto.webp", {
			type: "image/webp",
		});

		await expect(
			result.current.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [photo],
			}),
		).rejects.toBeInstanceOf(CaptchaRequiredError);
		expect(requestPresignedUploads).not.toHaveBeenCalled();
		expect(uploadImageToR2).not.toHaveBeenCalled();
		expect(createMarker).not.toHaveBeenCalled();
	});

	it("skips the preflight on the verified retry", async () => {
		vi.mocked(preflightMarker).mockResolvedValue({ action: "captcha" });
		const { result } = renderCreateMarker();

		await result.current.mutateAsync({
			lng: -57.71,
			lat: -25.29,
			type: "calle-inundada",
			description: undefined,
			photos: [],
			humanVerified: true,
		});

		expect(preflightMarker).not.toHaveBeenCalled();
		expect(createMarker).toHaveBeenCalledTimes(1);
	});

	it("stops before uploading with a wait message when the preflight reports a hard limit", async () => {
		vi.mocked(preflightMarker).mockResolvedValue({
			action: "limit",
			retryAfterSeconds: 120,
		});
		const { result } = renderCreateMarker();
		const photo = new File(["webp-bytes"], "foto.webp", {
			type: "image/webp",
		});

		const error = await result.current
			.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [photo],
			})
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(WriteLimitError);
		expect((error as WriteLimitError).retryAfterSeconds).toBe(120);
		expect((error as Error).message).toMatch(/2 min/);
		expect(requestPresignedUploads).not.toHaveBeenCalled();
		expect(createMarker).not.toHaveBeenCalled();
	});

	it("maps captcha_required from presign to CaptchaRequiredError", async () => {
		vi.mocked(requestPresignedUploads).mockRejectedValueOnce(
			new ApiClientError("Necesitamos verificarte", {
				status: 403,
				code: "captcha_required",
			}),
		);
		const { result } = renderCreateMarker();
		const photo = new File(["webp-bytes"], "foto.webp", {
			type: "image/webp",
		});

		await expect(
			result.current.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [photo],
			}),
		).rejects.toBeInstanceOf(CaptchaRequiredError);
		expect(uploadImageToR2).not.toHaveBeenCalled();
		expect(createMarker).not.toHaveBeenCalled();
	});

	it("maps captcha_required from create to CaptchaRequiredError", async () => {
		vi.mocked(createMarker).mockRejectedValueOnce(
			new ApiClientError("Necesitamos verificarte", {
				status: 403,
				code: "captcha_required",
			}),
		);
		const { result } = renderCreateMarker();

		await expect(
			result.current.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [],
				humanVerified: true,
			}),
		).rejects.toBeInstanceOf(CaptchaRequiredError);
	});

	it("maps rate_limited and captcha_unavailable responses to clear errors", async () => {
		vi.mocked(requestPresignedUploads).mockRejectedValueOnce(
			new ApiClientError("Demasiadas solicitudes", {
				status: 429,
				code: "rate_limited",
				retryAfterSeconds: 90,
			}),
		);
		const { result } = renderCreateMarker();
		const photo = new File(["webp-bytes"], "foto.webp", {
			type: "image/webp",
		});
		const limited = await result.current
			.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [photo],
			})
			.catch((caught: unknown) => caught);
		expect(limited).toBeInstanceOf(WriteLimitError);
		expect((limited as Error).message).toMatch(/2 min/);

		vi.mocked(createMarker).mockRejectedValueOnce(
			new ApiClientError("Captcha no disponible", {
				status: 503,
				code: "captcha_unavailable",
			}),
		);
		const unavailable = await result.current
			.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [],
				humanVerified: true,
			})
			.catch((caught: unknown) => caught);
		expect(unavailable).toBeInstanceOf(Error);
		expect((unavailable as Error).message).toMatch(/no está disponible|no pudimos/i);
	});
});

describe("useCreateMarker with photos", () => {
	it("creates the marker without requesting uploads when there are no photos", async () => {
		const { result } = renderCreateMarker();

		await waitFor(async () => {
			await result.current.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [],
			});
		});

		expect(requestPresignedUploads).not.toHaveBeenCalled();
		expect(uploadImageToR2).not.toHaveBeenCalled();
		expect(createMarker).toHaveBeenCalledWith({
			lng: -57.71,
			lat: -25.29,
			type: "calle-inundada",
			description: undefined,
			images: undefined,
		});
	});

	it("presigns, uploads directly and then creates the marker with the keys", async () => {
		const { result } = renderCreateMarker();
		const photo = new File(["webp-bytes"], "foto.webp", {
			type: "image/webp",
		});

		await waitFor(async () => {
			await result.current.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [photo],
			});
		});

		expect(requestPresignedUploads).toHaveBeenCalledWith([
			{ contentType: "image/webp", sizeBytes: photo.size },
		]);
		expect(uploadImageToR2).toHaveBeenCalledWith(
			expect.objectContaining({ key: PENDING_KEY }),
			photo,
		);
		expect(createMarker).toHaveBeenCalledWith({
			lng: -57.71,
			lat: -25.29,
			type: "calle-inundada",
			description: undefined,
			images: [{ key: PENDING_KEY, contentType: "image/webp" }],
		});
		expect(vi.mocked(uploadImageToR2).mock.invocationCallOrder[0]).toBeLessThan(
			vi.mocked(createMarker).mock.invocationCallOrder[0],
		);
	});

	it("does not create the marker when an upload fails", async () => {
		vi.mocked(uploadImageToR2).mockRejectedValueOnce(
			new Error("No se pudo subir la foto (error HTTP 403)"),
		);
		const { result } = renderCreateMarker();
		const photo = new File(["webp-bytes"], "foto.webp", {
			type: "image/webp",
		});

		await expect(
			result.current.mutateAsync({
				lng: -57.71,
				lat: -25.29,
				type: "calle-inundada",
				description: undefined,
				photos: [photo],
			}),
		).rejects.toThrow("No se pudo subir la foto");

		expect(createMarker).not.toHaveBeenCalled();
	});
});

describe("useSubmitMarkerResolution", () => {
	function renderResolutionHook() {
		const queryClient = new QueryClient({
			defaultOptions: {
				queries: { retry: false },
				mutations: { retry: false },
			},
		});
		queryClient.setQueryData<MarkerListResponse>(MARKERS_QUERY_KEY, {
			markers: [CREATED],
			pendingModerationCount: 0,
		});
		const wrapper = ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client: queryClient }, children);
		return {
			queryClient,
			...renderHook(() => useSubmitMarkerResolution(), { wrapper }),
		};
	}

	it("presigns, uploads and submits the resolution photo, then marks the cached marker pending_review", async () => {
		const updated = { ...CREATED, status: "pending_review" as const };
		vi.mocked(submitMarkerResolution).mockResolvedValue(updated);
		const photo = new File(["webp-bytes"], "solucion.webp", {
			type: "image/webp",
		});
		const { queryClient, result } = renderResolutionHook();

		await result.current.mutateAsync({ id: CREATED.id, photo });

		expect(requestPresignedUploads).toHaveBeenCalledWith([
			{ contentType: "image/webp", sizeBytes: photo.size },
		]);
		expect(uploadImageToR2).toHaveBeenCalledWith(
			expect.objectContaining({ key: PENDING_KEY }),
			photo,
		);
		expect(submitMarkerResolution).toHaveBeenCalledWith(CREATED.id, {
			image: { key: PENDING_KEY, contentType: "image/webp" },
		});
		expect(
			queryClient.getQueryData<MarkerListResponse>(MARKERS_QUERY_KEY)?.markers,
		).toEqual([updated]);
	});

	it("does not submit the resolution when upload fails", async () => {
		vi.mocked(uploadImageToR2).mockRejectedValueOnce(
			new Error("No se pudo subir la foto"),
		);
		const photo = new File(["webp-bytes"], "solucion.webp", {
			type: "image/webp",
		});
		const { result } = renderResolutionHook();

		await expect(
			result.current.mutateAsync({ id: CREATED.id, photo }),
		).rejects.toThrow("No se pudo subir la foto");
		expect(submitMarkerResolution).not.toHaveBeenCalled();
	});

	it("maps captcha_required and rate_limited errors", async () => {
		vi.mocked(requestPresignedUploads).mockRejectedValueOnce(
			new ApiClientError("Necesitamos verificarte", {
				status: 403,
				code: "captcha_required",
			}),
		);
		const photo = new File(["webp-bytes"], "solucion.webp", {
			type: "image/webp",
		});
		const { result } = renderResolutionHook();

		await expect(
			result.current.mutateAsync({ id: CREATED.id, photo }),
		).rejects.toBeInstanceOf(CaptchaRequiredError);

		vi.mocked(submitMarkerResolution).mockRejectedValueOnce(
			new ApiClientError("Demasiadas solicitudes", {
				status: 429,
				code: "rate_limited",
				retryAfterSeconds: 60,
			}),
		);
		await expect(
			result.current.mutateAsync({ id: CREATED.id, photo }),
		).rejects.toBeInstanceOf(WriteLimitError);
	});
});

describe("useCreateMarker moderation", () => {
	function renderCreateMarkerWithCache() {
		const queryClient = new QueryClient({
			defaultOptions: {
				queries: { retry: false },
				mutations: { retry: false },
			},
		});
		queryClient.setQueryData<MarkerListResponse>(MARKERS_QUERY_KEY, {
			markers: [],
			pendingModerationCount: 0,
		});
		const wrapper = ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client: queryClient }, children);
		return {
			queryClient,
			...renderHook(() => useCreateMarker(), { wrapper }),
		};
	}

	it("keeps markers pending moderation out of the map cache", async () => {
		vi.mocked(createMarker).mockResolvedValue({
			...CREATED,
			moderationStatus: "pending",
		});
		const { queryClient, result } = renderCreateMarkerWithCache();

		await result.current.mutateAsync({
			lng: -57.71,
			lat: -25.29,
			type: "calle-inundada",
			description: undefined,
			photos: [],
		});

		expect(queryClient.getQueryData(MARKERS_QUERY_KEY)).toEqual({
			markers: [],
			pendingModerationCount: 0,
		});
	});
});
