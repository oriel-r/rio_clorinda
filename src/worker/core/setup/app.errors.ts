import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import { createLogger } from "../../platform/cloudflare/logger";
import type { AppEnv } from "../types/env";

const notFoundLogger = createLogger(["api", "not-found"]);
const errorLogger = createLogger(["api", "error"]);

export function registerErrorHandlers(app: Hono<AppEnv>): void {
	app.notFound((c) => {
		notFoundLogger.warn("Endpoint not found", {
			requestId: c.get("requestId"),
			method: c.req.method,
			path: c.req.path,
		});

		return c.json<ApiErrorResponse>(
			{
				error: "Not Found",
				path: c.req.path,
			},
			404,
		);
	});

	app.onError((err, c) => {
		const isHttp = err instanceof HTTPException;
		const status = isHttp ? err.status : 500;
		const meta = {
			requestId: c.get("requestId"),
			method: c.req.method,
			path: c.req.path,
			status,
			error: err instanceof Error ? err.message : String(err),
		};

		if (status >= 500) {
			errorLogger.error("Unhandled API error", {
				...meta,
				stack: err instanceof Error ? err.stack : undefined,
			});
		} else {
			errorLogger.warn("Client HTTP error", meta);
		}

		if (isHttp) {
			if (err.res) {
				const errorResponse = err.getResponse();
				return c.newResponse(errorResponse.body, errorResponse);
			}
			return c.json<ApiErrorResponse>(
				{ error: err.message || "Bad Request" },
				err.status,
			);
		}

		return c.json<ApiErrorResponse>({ error: "Internal Server Error" }, 500);
	});
}
