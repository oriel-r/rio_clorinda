import { z } from "zod";

export const validationIssueSchema = z.object({
	path: z.string(),
	message: z.string(),
});

export type ValidationIssue = z.infer<typeof validationIssueSchema>;

export const apiErrorResponseSchema = z.object({
	error: z.string(),
	path: z.string().optional(),
	issues: z.array(validationIssueSchema).optional(),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export const healthResponseSchema = z.object({
	status: z.literal("ok"),
	timestamp: z.iso.datetime(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const helloResponseSchema = z.object({
	message: z.string(),
});

export type HelloResponse = z.infer<typeof helloResponseSchema>;

export const systemSettingResponseSchema = z.object({
	key: z.string(),
	value: z.string(),
	updatedAt: z.iso.datetime(),
});

export type SystemSettingResponse = z.infer<typeof systemSettingResponseSchema>;
