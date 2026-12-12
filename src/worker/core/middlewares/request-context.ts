import { defineMiddleware } from "hono/handler";
import { createLogger } from "../../platform/cloudflare/logger";
import type { AppEnv } from "../types/env";

const httpLogger = createLogger(["api", "http"]);

export const requestContextMiddleware = defineMiddleware<AppEnv>(
	async (c, next) => {
		const requestId = c.req.header("x-request-id") || crypto.randomUUID();
		c.set("requestId", requestId);

		const startedAt = performance.now();
		await next();

		c.header("X-Request-Id", requestId);
		httpLogger.info("HTTP request completed", {
			requestId,
			method: c.req.method,
			path: c.req.path,
			status: c.res.status,
			durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
		});
	},
);
