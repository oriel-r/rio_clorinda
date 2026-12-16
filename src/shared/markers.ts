import { z } from "zod";
import {
	MAX_MARKER_IMAGES,
	markerImageInputSchema,
	markerImageResponseSchema,
} from "./media";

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

export const MARKER_STATUSES = ["active", "resolved"] as const;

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

export const createMarkerBodySchema = markerPositionSchema.extend({
	type: creatableMarkerTypeSchema,
	description: markerDescriptionSchema,
	images: z
		.array(markerImageInputSchema)
		.max(MAX_MARKER_IMAGES)
		.optional()
		.transform((value) => (value && value.length > 0 ? value : undefined)),
});
export const updateMarkerBodySchema = z
	.object({
		lng: markerPositionSchema.shape.lng.optional(),
		lat: markerPositionSchema.shape.lat.optional(),
		status: markerStatusSchema.optional(),
	})
	.superRefine((value, ctx) => {
		const hasLng = value.lng !== undefined;
		const hasLat = value.lat !== undefined;
		if (hasLng !== hasLat) {
			ctx.addIssue({
				code: "custom",
				message: "lng and lat must be provided together",
				path: [hasLng ? "lat" : "lng"],
			});
		}
		if (!hasLng && !hasLat && value.status === undefined) {
			ctx.addIssue({
				code: "custom",
				message: "At least one of position or status must be provided",
			});
		}
	});

export type CreateMarkerBody = z.infer<typeof createMarkerBodySchema>;
export type UpdateMarkerBody = z.infer<typeof updateMarkerBodySchema>;

export const markerResponseSchema = z.object({
	id: z.uuid(),
	type: markerTypeSchema,
	status: markerStatusSchema,
	moderationStatus: markerModerationStatusSchema.default("approved"),
	description: z.string().nullable(),
	lng: z.number(),
	lat: z.number(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
	images: z.array(markerImageResponseSchema).default([]),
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
