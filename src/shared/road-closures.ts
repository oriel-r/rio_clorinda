import { z } from "zod";
import { MARKER_BOUNDS } from "./markers";

export const ROAD_CLOSURE_BOUNDS = MARKER_BOUNDS;

export const MAX_ROAD_CLOSURE_TITLE_LENGTH = 100;
export const MAX_ROAD_CLOSURE_DESCRIPTION_LENGTH = 280;
export const MAX_ACTIVE_ROAD_CLOSURES = 100;

export const ROAD_CLOSURE_STATES = ["scheduled", "active"] as const;
export type RoadClosureState = (typeof ROAD_CLOSURE_STATES)[number];

export const ROAD_CLOSURE_LIFECYCLE_STATES = [
	"scheduled",
	"active",
	"expired",
] as const;
export type RoadClosureLifecycleState =
	(typeof ROAD_CLOSURE_LIFECYCLE_STATES)[number];

export const roadClosureIdSchema = z
	.string()
	.min(1)
	.max(64)
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const roadClosureIdParamSchema = z.object({
	id: roadClosureIdSchema,
});

const isoDateTimeNormalizedSchema = z.iso
	.datetime({ offset: true })
	.transform((value) => new Date(value).toISOString());

const roadClosureTitleSchema = z
	.string()
	.trim()
	.min(1)
	.max(MAX_ROAD_CLOSURE_TITLE_LENGTH);

const roadClosureDescriptionSchema = z
	.string()
	.trim()
	.max(MAX_ROAD_CLOSURE_DESCRIPTION_LENGTH)
	.nullable()
	.optional()
	.transform((value) => (value && value.length > 0 ? value : null));

const roadClosureDescriptionPatchSchema = z
	.string()
	.trim()
	.max(MAX_ROAD_CLOSURE_DESCRIPTION_LENGTH)
	.nullable()
	.transform((value) => (value && value.length > 0 ? value : null))
	.optional();

const roadClosureLngSchema = z
	.number()
	.min(ROAD_CLOSURE_BOUNDS.minLng)
	.max(ROAD_CLOSURE_BOUNDS.maxLng);

const roadClosureLatSchema = z
	.number()
	.min(ROAD_CLOSURE_BOUNDS.minLat)
	.max(ROAD_CLOSURE_BOUNDS.maxLat);

export const createRoadClosureBodySchema = z
	.object({
		id: roadClosureIdSchema.optional(),
		title: roadClosureTitleSchema,
		description: roadClosureDescriptionSchema,
		lng: roadClosureLngSchema,
		lat: roadClosureLatSchema,
		startsAt: isoDateTimeNormalizedSchema
			.nullable()
			.optional()
			.transform((value) => value ?? null),
		endsAt: isoDateTimeNormalizedSchema
			.nullable()
			.optional()
			.transform((value) => value ?? null),
	})
	.superRefine((data, ctx) => {
		if (
			data.startsAt !== null &&
			data.endsAt !== null &&
			Date.parse(data.endsAt) <= Date.parse(data.startsAt)
		) {
			ctx.addIssue({
				code: "custom",
				path: ["endsAt"],
				message: "La fecha de reapertura debe ser posterior al inicio.",
			});
		}
	});

export type CreateRoadClosureBody = z.infer<typeof createRoadClosureBodySchema>;

export const updateRoadClosureBodySchema = z
	.object({
		title: roadClosureTitleSchema.optional(),
		description: roadClosureDescriptionPatchSchema,
		lng: roadClosureLngSchema.optional(),
		lat: roadClosureLatSchema.optional(),
		startsAt: isoDateTimeNormalizedSchema.nullable().optional(),
		endsAt: isoDateTimeNormalizedSchema.nullable().optional(),
	})
	.superRefine((data, ctx) => {
		const hasUpdate =
			data.title !== undefined ||
			data.description !== undefined ||
			data.lng !== undefined ||
			data.lat !== undefined ||
			data.startsAt !== undefined ||
			data.endsAt !== undefined;
		if (!hasUpdate) {
			ctx.addIssue({
				code: "custom",
				message: "Debe indicar al menos un campo para actualizar.",
			});
			return;
		}
		if (
			data.startsAt !== undefined &&
			data.startsAt !== null &&
			data.endsAt !== undefined &&
			data.endsAt !== null &&
			Date.parse(data.endsAt) <= Date.parse(data.startsAt)
		) {
			ctx.addIssue({
				code: "custom",
				path: ["endsAt"],
				message: "La fecha de reapertura debe ser posterior al inicio.",
			});
		}
	});

export type UpdateRoadClosureBody = z.infer<typeof updateRoadClosureBodySchema>;

export const roadClosureResponseSchema = z.object({
	id: z.string(),
	title: z.string(),
	description: z.string().nullable(),
	lng: z.number(),
	lat: z.number(),
	startsAt: z.iso.datetime().nullable(),
	endsAt: z.iso.datetime().nullable(),
	createdAt: z.iso.datetime(),
	updatedAt: z.iso.datetime(),
});

export type RoadClosureResponse = z.infer<typeof roadClosureResponseSchema>;

export const roadClosureListResponseSchema = z.object({
	roadClosures: z.array(roadClosureResponseSchema),
});

export type RoadClosureListResponse = z.infer<
	typeof roadClosureListResponseSchema
>;

export function resolveRoadClosureState(
	closure: Pick<RoadClosureResponse, "startsAt" | "endsAt">,
	nowMs: number = Date.now(),
): RoadClosureLifecycleState {
	if (closure.endsAt !== null) {
		const endsAtMs = Date.parse(closure.endsAt);
		if (Number.isFinite(endsAtMs) && nowMs >= endsAtMs) {
			return "expired";
		}
	}
	if (closure.startsAt !== null) {
		const startsAtMs = Date.parse(closure.startsAt);
		if (Number.isFinite(startsAtMs) && nowMs < startsAtMs) {
			return "scheduled";
		}
	}
	return "active";
}

export function isRoadClosureVisible(
	closure: Pick<RoadClosureResponse, "startsAt" | "endsAt">,
	nowMs: number = Date.now(),
): boolean {
	return resolveRoadClosureState(closure, nowMs) !== "expired";
}
