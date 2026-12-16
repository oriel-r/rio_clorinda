import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type {
	ApiErrorResponse,
	SystemSettingResponse,
} from "../../../shared/api";
import { requireOperatorToken } from "../../core/middlewares/operator-auth";
import { cfRateLimit } from "../../core/middlewares/report-guard";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";
import {
	systemSettingParamSchema,
	upsertSystemSettingBodySchema,
} from "./system.validation";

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
	.get("/hello", (c) => c.json(c.get("services").system.getHello()))
	.get(
		"/settings/:key",
		validate("param", systemSettingParamSchema),
		async (c) => {
			const { key } = c.req.valid("param");
			const setting = await c.get("services").system.getSetting(key);
			if (!setting) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			return c.json<SystemSettingResponse>(setting);
		},
	)
	.put(
		"/settings/:key",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		requireOperatorToken,
		validate("param", systemSettingParamSchema),
		validate("json", upsertSystemSettingBodySchema),
		async (c) => {
			const { key } = c.req.valid("param");
			const { value } = c.req.valid("json");
			const setting = await c.get("services").system.upsertSetting(key, value);
			return c.json<SystemSettingResponse>(setting);
		},
	);
