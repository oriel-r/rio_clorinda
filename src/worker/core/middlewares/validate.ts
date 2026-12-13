import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import { HTTPException } from "hono/http-exception";
import type * as v4 from "zod/v4/core";
import type { ApiErrorResponse, ValidationIssue } from "../../../shared/api";

export function validate<
	T extends v4.$ZodType,
	Target extends keyof ValidationTargets,
>(target: Target, schema: T) {
	return zValidator(target, schema, (result, c) => {
		if (!result.success) {
			const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
				path: issue.path.map(String).join("."),
				message: issue.message,
			}));

			throw new HTTPException(400, {
				res: c.json<ApiErrorResponse>(
					{ error: "Validation Error", issues },
					400,
				),
				cause: result.error,
			});
		}
	});
}
