import {
	createInsertSchema,
	createSelectSchema,
	createUpdateSchema,
} from "drizzle-orm/zod";
import { z } from "zod";
import { systemSettings } from "./system.schema";

export const SYSTEM_SETTING_KEY_PATTERN = /^[a-zA-Z0-9._-]+$/;
export const MAX_SYSTEM_SETTING_KEY_LENGTH = 128;
export const MAX_SYSTEM_SETTING_VALUE_LENGTH = 10_000;

const systemSettingRefinements = {
	key: (schema: z.ZodString) =>
		schema
			.min(1)
			.max(MAX_SYSTEM_SETTING_KEY_LENGTH)
			.regex(SYSTEM_SETTING_KEY_PATTERN),
	value: (schema: z.ZodString) => schema.max(MAX_SYSTEM_SETTING_VALUE_LENGTH),
	updatedAt: () => z.iso.datetime(),
};

export const selectSystemSettingSchema = createSelectSchema(
	systemSettings,
	systemSettingRefinements,
);

export const insertSystemSettingSchema = createInsertSchema(
	systemSettings,
	systemSettingRefinements,
);

export const updateSystemSettingSchema = createUpdateSchema(
	systemSettings,
	systemSettingRefinements,
);

export const systemSettingParamSchema = selectSystemSettingSchema.pick({
	key: true,
});

export const upsertSystemSettingBodySchema = insertSystemSettingSchema.pick({
	value: true,
});

export type SystemSettingParam = z.infer<typeof systemSettingParamSchema>;
export type UpsertSystemSettingBody = z.infer<
	typeof upsertSystemSettingBodySchema
>;
export type UpdateSystemSettingInput = z.infer<
	typeof updateSystemSettingSchema
>;
