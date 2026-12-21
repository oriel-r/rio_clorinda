import { describe, expect, it } from "vitest";
import {
	createMarkerBodySchema,
	isDonationMarkerType,
	isHazardMarkerType,
	MAX_MARKER_DESCRIPTION_LENGTH,
	markerListResponseSchema,
	markerResponseSchema,
	respondMarkerFollowUpBodySchema,
	submitMarkerResolutionBodySchema,
	updateMarkerBodySchema,
} from "./markers";

const POSITION = { lng: -57.7, lat: -25.28 };
const DONATION_PAYLOAD = {
	...POSITION,
	type: "punto-de-donaciones" as const,
	contactPhone: "3718 562269",
	donationCategories: ["alimentos" as const, "agua-potable" as const],
};

describe("createMarkerBodySchema", () => {
	it("accepts each creatable marker type", () => {
		for (const type of [
			"calle-inundada",
			"arbol-caido",
			"poste-caido",
		] as const) {
			expect(createMarkerBodySchema.safeParse({ ...POSITION, type }).success).toBe(
				true,
			);
		}
		expect(createMarkerBodySchema.safeParse(DONATION_PAYLOAD).success).toBe(
			true,
		);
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

	it("rejects images on donation points", () => {
		const result = createMarkerBodySchema.safeParse({
			...DONATION_PAYLOAD,
			images: [{ key: PENDING_KEY, contentType: "image/webp" }],
		});
		expect(result.success).toBe(false);
		expect(result.error?.issues.map((issue) => issue.path.join("."))).toContain(
			"images",
		);
	});
});

describe("createMarkerBodySchema donation fields", () => {
	it("normalizes contactPhone and deduplicates donationCategories", () => {
		const parsed = createMarkerBodySchema.parse({
			...DONATION_PAYLOAD,
			contactPhone: "03718 15-562269",
			donationCategories: ["alimentos", "alimentos", "ropa-y-calzado"],
		});
		expect(parsed.contactPhone).toBe("+5493718562269");
		expect(parsed.donationCategories).toEqual(["alimentos", "ropa-y-calzado"]);
	});

	it("requires contactPhone and at least one donation category", () => {
		const missingBoth = createMarkerBodySchema.safeParse({
			...POSITION,
			type: "punto-de-donaciones",
		});
		expect(missingBoth.success).toBe(false);
		const paths = missingBoth.error?.issues.map((issue) => issue.path.join("."));
		expect(paths).toContain("contactPhone");
		expect(paths).toContain("donationCategories");

		const emptyCategories = createMarkerBodySchema.safeParse({
			...DONATION_PAYLOAD,
			donationCategories: [],
		});
		expect(emptyCategories.success).toBe(false);

		const invalidPhone = createMarkerBodySchema.safeParse({
			...DONATION_PAYLOAD,
			contactPhone: "1234",
		});
		expect(invalidPhone.success).toBe(false);
	});

	it("rejects contactPhone and donationCategories on hazard markers", () => {
		expect(
			createMarkerBodySchema.safeParse({
				...POSITION,
				type: "calle-inundada",
				contactPhone: "3718 562269",
			}).success,
		).toBe(false);
		expect(
			createMarkerBodySchema.safeParse({
				...POSITION,
				type: "arbol-caido",
				donationCategories: ["alimentos"],
			}).success,
		).toBe(false);
	});
});

describe("updateMarkerBodySchema", () => {
	it("accepts a valid position patch", () => {
		expect(updateMarkerBodySchema.safeParse(POSITION).success).toBe(true);
	});

	it("strips status when sent alongside a position", () => {
		expect(
			updateMarkerBodySchema.parse({ ...POSITION, status: "resolved" }),
		).toEqual(POSITION);
	});

	it("rejects status-only patches, empty patches, half positions and out-of-bounds coordinates", () => {
		expect(
			updateMarkerBodySchema.safeParse({ status: "resolved" }).success,
		).toBe(false);
		expect(
			updateMarkerBodySchema.safeParse({ status: "active" }).success,
		).toBe(false);
		expect(updateMarkerBodySchema.safeParse({}).success).toBe(false);
		expect(updateMarkerBodySchema.safeParse({ lng: POSITION.lng }).success).toBe(
			false,
		);
		expect(updateMarkerBodySchema.safeParse({ lat: POSITION.lat }).success).toBe(
			false,
		);
		expect(
			updateMarkerBodySchema.safeParse({ lng: 0, lat: 0 }).success,
		).toBe(false);
	});
});

describe("submitMarkerResolutionBodySchema", () => {
	it("accepts valid pending webp and jpeg images", () => {
		expect(
			submitMarkerResolutionBodySchema.safeParse({
				image: {
					key: `pending/${crypto.randomUUID()}.webp`,
					contentType: "image/webp",
				},
			}).success,
		).toBe(true);
		expect(
			submitMarkerResolutionBodySchema.safeParse({
				image: {
					key: `pending/${crypto.randomUUID()}.jpg`,
					contentType: "image/jpeg",
				},
			}).success,
		).toBe(true);
	});

	it("rejects missing images, invalid prefixes and mismatched extensions", () => {
		expect(submitMarkerResolutionBodySchema.safeParse({}).success).toBe(false);
		expect(
			submitMarkerResolutionBodySchema.safeParse({
				image: {
					key: `markers/${crypto.randomUUID()}.webp`,
					contentType: "image/webp",
				},
			}).success,
		).toBe(false);
		expect(
			submitMarkerResolutionBodySchema.safeParse({
				image: {
					key: `pending/${crypto.randomUUID()}.jpg`,
					contentType: "image/webp",
				},
			}).success,
		).toBe(false);
	});
});

describe("isHazardMarkerType", () => {
	it("classifies hazard, aid and legacy types", () => {
		expect(isHazardMarkerType("calle-inundada")).toBe(true);
		expect(isHazardMarkerType("arbol-caido")).toBe(true);
		expect(isHazardMarkerType("poste-caido")).toBe(true);
		expect(isHazardMarkerType("punto-de-donaciones")).toBe(false);
		expect(isHazardMarkerType("sin-clasificar")).toBe(false);
	});
});

describe("isDonationMarkerType", () => {
	it("returns true only for punto-de-donaciones", () => {
		expect(isDonationMarkerType("punto-de-donaciones")).toBe(true);
		expect(isDonationMarkerType("calle-inundada")).toBe(false);
		expect(isDonationMarkerType("sin-clasificar")).toBe(false);
	});
});

describe("markerResponseSchema", () => {
	it("requires a type and allows a null description", () => {
		const base = {
			id: crypto.randomUUID(),
			status: "active" as const,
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
		expect(
			markerResponseSchema.safeParse({
				id: base.id,
				type: "calle-inundada",
				description: null,
				lng: base.lng,
				lat: base.lat,
				createdAt: base.createdAt,
				updatedAt: base.updatedAt,
			}).success,
		).toBe(false);
	});

	it("defaults images to an empty array for legacy responses", () => {
		const parsed = markerResponseSchema.parse({
			id: crypto.randomUUID(),
			type: "calle-inundada",
			status: "active",
			description: null,
			lng: POSITION.lng,
			lat: POSITION.lat,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
		});
		expect(parsed.images).toEqual([]);
		expect(parsed.moderationStatus).toBe("approved");
		expect(parsed.contactPhone).toBeNull();
		expect(parsed.donationCategories).toEqual([]);
		expect(parsed.isOwner).toBe(false);
		expect(parsed.followUpPending).toBe(false);
		expect(parsed.followUpMuted).toBe(false);
		expect(parsed.lastConfirmedActiveAt).toBeNull();
	});

	it("validates respondMarkerFollowUpBodySchema strictly", () => {
		expect(
			respondMarkerFollowUpBodySchema.safeParse({ action: "still_active" })
				.success,
		).toBe(true);
		expect(
			respondMarkerFollowUpBodySchema.safeParse({ action: "mute" }).success,
		).toBe(true);
		expect(
			respondMarkerFollowUpBodySchema.safeParse({ action: "resolved" }).success,
		).toBe(false);
		expect(
			respondMarkerFollowUpBodySchema.safeParse({
				action: "mute",
				extra: true,
			}).success,
		).toBe(false);
	});

	it("accepts pending_review status", () => {
		const parsed = markerResponseSchema.safeParse({
			id: crypto.randomUUID(),
			type: "arbol-caido",
			status: "pending_review",
			description: null,
			lng: POSITION.lng,
			lat: POSITION.lat,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
		});
		expect(parsed.success).toBe(true);
	});

	it("accepts pending moderation and rejects unknown statuses", () => {
		const base = {
			id: crypto.randomUUID(),
			type: "calle-inundada" as const,
			status: "active" as const,
			description: null,
			lng: POSITION.lng,
			lat: POSITION.lat,
			createdAt: "2026-12-14T00:00:00.000Z",
			updatedAt: "2026-12-14T00:00:00.000Z",
		};
		expect(
			markerResponseSchema.safeParse({ ...base, moderationStatus: "pending" })
				.success,
		).toBe(true);
		expect(
			markerResponseSchema.safeParse({ ...base, moderationStatus: "blocked" })
				.success,
		).toBe(false);
	});
});

describe("markerListResponseSchema", () => {
	it("defaults the pending moderation count for legacy responses", () => {
		expect(markerListResponseSchema.parse({ markers: [] })).toEqual({
			markers: [],
			pendingModerationCount: 0,
		});
	});

	it("rejects negative pending counts", () => {
		expect(
			markerListResponseSchema.safeParse({
				markers: [],
				pendingModerationCount: -1,
			}).success,
		).toBe(false);
	});
});
