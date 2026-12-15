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
export const updateMarkerBodySchema = markerPositionSchema;

export type CreateMarkerBody = z.infer<typeof createMarkerBodySchema>;
export type UpdateMarkerBody = z.infer<typeof updateMarkerBodySchema>;

export const markerResponseSchema = z.object({
	id: z.uuid(),
	type: markerTypeSchema,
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
});

export type MarkerListResponse = z.infer<typeof markerListResponseSchema>;
