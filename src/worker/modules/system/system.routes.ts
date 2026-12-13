import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import type { AppEnv } from "../../core/types/env";

export const systemRouter = new Hono<AppEnv>()
	.get("/health", async (c) => {
		try {
			const health = await c.get("services").system.getHealth();
			return c.json(health);
		} catch (cause) {
			throw new HTTPException(503, {
				res: c.json<ApiErrorResponse>({ error: "Service Unavailable" }, 503),
				cause,
			});
		}
	})
	.get("/hello", (c) => c.json(c.get("services").system.getHello()));
