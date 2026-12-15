import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	createMarker,
	requestPresignedUploads,
	updateMarkerStatus,
	uploadImageToR2,
} from "@/lib/api";
import { useCreateMarker, useUpdateMarkerStatus } from "./use-markers";

vi.mock("@/lib/api", () => ({
	listMarkers: vi.fn(),
	createMarker: vi.fn(),
	deleteMarker: vi.fn(),
	moveMarker: vi.fn(),
	updateMarkerStatus: vi.fn(),
	requestPresignedUploads: vi.fn(),
	uploadImageToR2: vi.fn(),
}));

const PENDING_KEY = "pending/7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60.webp";
const CREATED = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f61",
	type: "calle-inundada" as const,
	status: "active" as const,
	description: null,
	lng: -57.71,
	lat: -25.29,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
	images: [],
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

describe("useUpdateMarkerStatus", () => {
	it("patches the marker status through the API", async () => {
		vi.mocked(updateMarkerStatus).mockResolvedValue({
			...CREATED,
			status: "resolved",
		});
		const queryClient = new QueryClient({
			defaultOptions: {
				queries: { retry: false },
				mutations: { retry: false },
			},
		});
		const wrapper = ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client: queryClient }, children);
		const { result } = renderHook(() => useUpdateMarkerStatus(), { wrapper });

		await waitFor(async () => {
			await result.current.mutateAsync({
				id: CREATED.id,
				status: "resolved",
			});
		});

		expect(updateMarkerStatus).toHaveBeenCalledWith(CREATED.id, "resolved");
		expect(result.current.data?.status).toBe("resolved");
	});
});
