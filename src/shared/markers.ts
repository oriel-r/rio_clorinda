import { z } from "zod";

export const MARKER_BOUNDS = {
	minLng: -57.86,
	minLat: -25.4,
	maxLng: -57.52,
	maxLat: -25.16,
} as const;

export const MAX_ACTIVE_MARKERS = 500;

export const markerPositionSchema = z.object({
	lng: z.number().min(MARKER_BOUNDS.minLng).max(MARKER_BOUNDS.maxLng),
	lat: z.number().min(MARKER_BOUNDS.minLat).max(MARKER_BOUNDS.maxLat),
});

export type MarkerPosition = z.infer<typeof markerPositionSchema>;

export const markerIdParamSchema = z.object({ id: z.uuid() });

export const createMarkerBodySchema = markerPositionSchema;
export const updateMarkerBodySchema = markerPositionSchema;

export type CreateMarkerBody = z.infer<typeof createMarkerBodySchema>;
export type UpdateMarkerBody = z.infer<typeof updateMarkerBodySchema>;

export const markerResponseSchema = z.object({
	id: z.uuid(),
	lng: z.number(),
	lat: z.number(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});

export type MarkerResponse = z.infer<typeof markerResponseSchema>;

export const markerListResponseSchema = z.object({
	markers: z.array(markerResponseSchema),
});

export type MarkerListResponse = z.infer<typeof markerListResponseSchema>;
