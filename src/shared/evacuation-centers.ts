import { z } from "zod";

export const evacuationCenterIdParamSchema = z.object({
	id: z
		.string()
		.min(1)
		.max(64)
		.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export const evacuationCenterResponseSchema = z.object({
	id: z.string(),
	name: z.string(),
	lng: z.number(),
	lat: z.number(),
});

export type EvacuationCenterResponse = z.infer<
	typeof evacuationCenterResponseSchema
>;

export const evacuationCenterListResponseSchema = z.object({
	evacuationCenters: z.array(evacuationCenterResponseSchema),
});

export type EvacuationCenterListResponse = z.infer<
	typeof evacuationCenterListResponseSchema
>;
