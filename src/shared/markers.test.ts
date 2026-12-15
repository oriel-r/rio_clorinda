import { describe, expect, it } from "vitest";
import {
	createMarkerBodySchema,
	MAX_MARKER_DESCRIPTION_LENGTH,
	markerResponseSchema,
} from "./markers";

const POSITION = { lng: -57.7, lat: -25.28 };

describe("createMarkerBodySchema", () => {
	it("accepts each creatable marker type", () => {
		for (const type of [
			"calle-inundada",
			"arbol-caido",
			"poste-caido",
			"punto-de-donaciones",
		] as const) {
			expect(createMarkerBodySchema.safeParse({ ...POSITION, type }).success).toBe(
				true,
			);
		}
	});

	it("rejects unknown, missing and legacy types", () => {
		expect(
			createMarkerBodySchema.safeParse({ ...POSITION, type: "otro" }).success,
		).toBe(false);
		expect(createMarkerBodySchema.safeParse(POSITION).success).toBe(false);
		expect(
			createMarkerBodySchema.safeParse({ ...POSITION, type: "sin-clasificar" })
				.success,
		).toBe(false);
	});

	it("trims the description and turns blank text into undefined", () => {
		expect(
			createMarkerBodySchema.parse({
				...POSITION,
				type: "calle-inundada",
				description: "  Agua hasta la vereda  ",
			}).description,
		).toBe("Agua hasta la vereda");
		expect(
			createMarkerBodySchema.parse({
				...POSITION,
				type: "calle-inundada",
				description: "   ",
			}).description,
		).toBeUndefined();
		expect(
			createMarkerBodySchema.parse({ ...POSITION, type: "calle-inundada" })
				.description,
		).toBeUndefined();
	});

	it("rejects descriptions longer than the limit", () => {
		expect(
			createMarkerBodySchema.safeParse({
				...POSITION,
				type: "calle-inundada",
				description: "x".repeat(MAX_MARKER_DESCRIPTION_LENGTH + 1),
			}).success,
		).toBe(false);
	});

	it("still rejects positions outside Clorinda bounds", () => {
		expect(
			createMarkerBodySchema.safeParse({ lng: 0, lat: 0, type: "arbol-caido" })
				.success,
		).toBe(false);
	});
});

describe("createMarkerBodySchema images", () => {
	const PENDING_KEY = `pending/${crypto.randomUUID()}.webp`;

	it("accepts up to three pending image uploads", () => {
		const images = Array.from({ length: 3 }, () => ({
			key: `pending/${crypto.randomUUID()}.webp`,
			contentType: "image/webp" as const,
		}));
		expect(
			createMarkerBodySchema.safeParse({ ...POSITION, type: "calle-inundada", images })
				.success,
		).toBe(true);
	});

	it("rejects more than three images and turns an empty array into undefined", () => {
		const images = Array.from({ length: 4 }, () => ({
			key: `pending/${crypto.randomUUID()}.webp`,
			contentType: "image/webp" as const,
		}));
		expect(
			createMarkerBodySchema.safeParse({
				...POSITION,
				type: "calle-inundada",
				images,
			}).success,
		).toBe(false);
		expect(
			createMarkerBodySchema.parse({
				...POSITION,
				type: "calle-inundada",
				images: [],
			}).images,
		).toBeUndefined();
	});

	it("accepts a single pending image", () => {
		expect(
			createMarkerBodySchema.parse({
				...POSITION,
				type: "calle-inundada",
				images: [{ key: PENDING_KEY, contentType: "image/webp" }],
			}).images,
		).toEqual([{ key: PENDING_KEY, contentType: "image/webp" }]);
	});
});

describe("markerResponseSchema", () => {
	it("requires a type and allows a null description", () => {
		const base = {
			id: crypto.randomUUID(),
			lng: POSITION.lng,
			lat: POSITION.lat,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
		};
		expect(
			markerResponseSchema.safeParse({ ...base, type: "sin-clasificar", description: null })
				.success,
		).toBe(true);
		expect(
			markerResponseSchema.safeParse({ ...base, description: null }).success,
		).toBe(false);
	});

	it("defaults images to an empty array for legacy responses", () => {
		const parsed = markerResponseSchema.parse({
			id: crypto.randomUUID(),
			type: "calle-inundada",
			description: null,
			lng: POSITION.lng,
			lat: POSITION.lat,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
		});
		expect(parsed.images).toEqual([]);
	});
});
