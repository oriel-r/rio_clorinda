import { defineMiddleware } from "hono/handler";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import type { AppEnv } from "../types/env";

const encoder = new TextEncoder();

function constantTimeEqualStrings(left: string, right: string): boolean {
	const leftBytes = encoder.encode(left);
	const rightBytes = encoder.encode(right);
	const maxLength = Math.max(leftBytes.length, rightBytes.length);
	let diff = leftBytes.length ^ rightBytes.length;
	for (let index = 0; index < maxLength; index += 1) {
		diff |=
			(leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
	}
	return diff === 0;
}

export const requireOperatorToken = defineMiddleware<AppEnv>(
	async (c, next) => {
		const expected = c.env.OPERATOR_TOKEN?.trim();
		if (!expected) {
			throw new HTTPException(503, {
				res: c.json<ApiErrorResponse>(
					{
						error: "Operator access is not configured",
						code: "operator_auth_required",
					},
					503,
				),
			});
		}
		const header = c.req.header("authorization") ?? "";
		const match = /^Bearer\s+(.+)$/i.exec(header);
		const token = match?.[1]?.trim() ?? "";
		if (!token || !constantTimeEqualStrings(token, expected)) {
			throw new HTTPException(401, {
				res: c.json<ApiErrorResponse>(
					{ error: "Unauthorized", code: "operator_auth_required" },
					401,
				),
			});
		}
		await next();
	},
);
