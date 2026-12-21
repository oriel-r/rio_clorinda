import { z } from "zod";
import {
	MAX_MARKER_IMAGES,
	markerImageInputSchema,
	markerImageResponseSchema,
} from "./media";
import {
	buildMarkerPhoneLinks,
	formatMarkerPhone,
	MAX_MARKER_PHONE_INPUT_LENGTH,
	normalizeMarkerPhone,
} from "./phone";

export {
	buildMarkerPhoneLinks,
	formatMarkerPhone,
	MAX_MARKER_PHONE_INPUT_LENGTH,
	normalizeMarkerPhone,
};

export const MARKER_BOUNDS = {
	minLng: -57.86,
	minLat: -25.4,
	maxLng: -57.52,
	maxLat: -25.16,
} as const;

export const MAX_ACTIVE_MARKERS = 500;

export const MAX_MARKER_DESCRIPTION_LENGTH = 140;

export const CREATABLE_MARKER_TYPES = [
	"calle-inundada",
	"arbol-caido",
	"poste-caido",
	"punto-de-donaciones",
] as const;

export const LEGACY_MARKER_TYPE = "sin-clasificar";

export const MARKER_TYPES = [
	...CREATABLE_MARKER_TYPES,
	LEGACY_MARKER_TYPE,
] as const;

export const markerTypeSchema = z.enum(MARKER_TYPES);
export const creatableMarkerTypeSchema = z.enum(CREATABLE_MARKER_TYPES);

export type MarkerType = z.infer<typeof markerTypeSchema>;
export type CreatableMarkerType = z.infer<typeof creatableMarkerTypeSchema>;

export const MARKER_STATUSES = [
	"active",
	"pending_review",
	"resolved",
] as const;

export const markerStatusSchema = z.enum(MARKER_STATUSES);

export type MarkerStatus = z.infer<typeof markerStatusSchema>;

export const MARKER_MODERATION_STATUSES = ["pending", "approved"] as const;

export const markerModerationStatusSchema = z.enum(MARKER_MODERATION_STATUSES);

export type MarkerModerationStatus = z.infer<
	typeof markerModerationStatusSchema
>;

export const HAZARD_MARKER_TYPES = [
	"calle-inundada",
	"arbol-caido",
	"poste-caido",
] as const satisfies readonly MarkerType[];

export type HazardMarkerType = (typeof HAZARD_MARKER_TYPES)[number];

export function isHazardMarkerType(type: MarkerType): type is HazardMarkerType {
	return (HAZARD_MARKER_TYPES as readonly MarkerType[]).includes(type);
}

export const DONATION_CATEGORIES = [
	"alimentos",
	"agua-potable",
	"ropa-y-calzado",
	"colchones-y-frazadas",
	"higiene-y-limpieza",
	"medicamentos",
	"alimento-para-mascotas",
	"otros",
] as const;

export const donationCategorySchema = z.enum(DONATION_CATEGORIES);
export type DonationCategory = z.infer<typeof donationCategorySchema>;

export function isDonationMarkerType(
	type: MarkerType,
): type is "punto-de-donaciones" {
	return type === "punto-de-donaciones";
}

export const markerPositionSchema = z.object({
	lng: z.number().min(MARKER_BOUNDS.minLng).max(MARKER_BOUNDS.maxLng),
	lat: z.number().min(MARKER_BOUNDS.minLat).max(MARKER_BOUNDS.maxLat),
});

export type MarkerPosition = z.infer<typeof markerPositionSchema>;

export const markerIdParamSchema = z.object({ id: z.uuid() });

export const markerImageParamSchema = z.object({
	id: z.uuid(),
	imageId: z.uuid(),
});

export const markerDescriptionSchema = z
	.string()
	.trim()
	.max(MAX_MARKER_DESCRIPTION_LENGTH)
	.optional()
	.transform((value) => (value && value.length > 0 ? value : undefined));

export const markerContactPhoneSchema = z
	.string()
	.trim()
	.max(MAX_MARKER_PHONE_INPUT_LENGTH)
	.transform((value, ctx) => {
		if (value.length === 0) {
			return undefined;
		}
		const normalized = normalizeMarkerPhone(value);
		if (!normalized) {
			ctx.addIssue({
				code: "custom",
				message:
					"Ingresá un teléfono válido con código de área (ej. 3718 562269 o +595 981 123456).",
			});
			return z.NEVER;
		}
		return normalized;
	})
	.optional();

export const markerDonationCategoriesSchema = z
	.array(donationCategorySchema)
	.transform((value) =>
		value.length > 0 ? Array.from(new Set(value)) : undefined,
	)
	.optional();

export const createMarkerBodySchema = markerPositionSchema
	.extend({
		type: creatableMarkerTypeSchema,
		description: markerDescriptionSchema,
		contactPhone: markerContactPhoneSchema,
		donationCategories: markerDonationCategoriesSchema,
		images: z
			.array(markerImageInputSchema)
			.max(MAX_MARKER_IMAGES)
			.optional()
			.transform((value) => (value && value.length > 0 ? value : undefined)),
	})
	.superRefine((data, ctx) => {
		if (data.type === "punto-de-donaciones") {
			if (!data.contactPhone) {
				ctx.addIssue({
					code: "custom",
					path: ["contactPhone"],
					message: "Ingresá un teléfono de contacto.",
				});
			}
			if (!data.donationCategories || data.donationCategories.length === 0) {
				ctx.addIssue({
					code: "custom",
					path: ["donationCategories"],
					message: "Elegí al menos una categoría.",
				});
			}
			if (data.images && data.images.length > 0) {
				ctx.addIssue({
					code: "custom",
					path: ["images"],
					message: "Los puntos de donaciones no admiten fotos.",
				});
			}
			return;
		}
		if (data.contactPhone !== undefined) {
			ctx.addIssue({
				code: "custom",
				path: ["contactPhone"],
				message: "El teléfono solo corresponde a puntos de donaciones.",
			});
		}
		if (data.donationCategories !== undefined) {
			ctx.addIssue({
				code: "custom",
				path: ["donationCategories"],
				message: "Las categorías solo corresponden a puntos de donaciones.",
			});
		}
	});
export const updateMarkerBodySchema = markerPositionSchema;

export const submitMarkerResolutionBodySchema = z.object({
	image: markerImageInputSchema,
});

export const MARKER_FOLLOW_UP_ACTIONS = ["still_active", "mute"] as const;
export const markerFollowUpActionSchema = z.enum(MARKER_FOLLOW_UP_ACTIONS);
export type MarkerFollowUpAction = z.infer<typeof markerFollowUpActionSchema>;

export const respondMarkerFollowUpBodySchema = z.strictObject({
	action: markerFollowUpActionSchema,
});
export type RespondMarkerFollowUpBody = z.infer<
	typeof respondMarkerFollowUpBodySchema
>;

export type CreateMarkerBody = z.infer<typeof createMarkerBodySchema>;
export type UpdateMarkerBody = z.infer<typeof updateMarkerBodySchema>;
export type SubmitMarkerResolutionBody = z.infer<
	typeof submitMarkerResolutionBodySchema
>;

export const markerResponseSchema = z.object({
	id: z.uuid(),
	type: markerTypeSchema,
	status: markerStatusSchema,
	moderationStatus: markerModerationStatusSchema.default("approved"),
	description: z.string().nullable(),
	contactPhone: z.string().nullable().default(null),
	donationCategories: z.array(donationCategorySchema).default([]),
	lng: z.number(),
	lat: z.number(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
	images: z.array(markerImageResponseSchema).default([]),
	isOwner: z.boolean().default(false),
	followUpPending: z.boolean().default(false),
	followUpMuted: z.boolean().default(false),
	lastConfirmedActiveAt: z.iso.datetime().nullable().default(null),
});

export type MarkerResponse = z.infer<typeof markerResponseSchema>;

export const markerListResponseSchema = z.object({
	markers: z.array(markerResponseSchema),
	pendingModerationCount: z.number().int().nonnegative().default(0),
});

export type MarkerListResponse = z.infer<typeof markerListResponseSchema>;

export const reportPreflightRequestSchema = markerPositionSchema.extend({
	type: creatableMarkerTypeSchema,
	hasPhotos: z.boolean(),
});

export type ReportPreflightRequest = z.infer<
	typeof reportPreflightRequestSchema
>;

export const reportPreflightResponseSchema = z.discriminatedUnion("action", [
	z.object({ action: z.literal("allow") }),
	z.object({ action: z.literal("captcha") }),
	z.object({
		action: z.literal("limit"),
		retryAfterSeconds: z.number().int().positive(),
	}),
]);

export type ReportPreflightResponse = z.infer<
	typeof reportPreflightResponseSchema
>;

export const humanVerificationRequestSchema = z.object({
	turnstileToken: z.string().min(1).max(2048),
});

export type HumanVerificationRequest = z.infer<
	typeof humanVerificationRequestSchema
>;

export const humanVerificationResponseSchema = z.object({
	verifiedUntil: z.iso.datetime(),
});

export type HumanVerificationResponse = z.infer<
	typeof humanVerificationResponseSchema
>;
