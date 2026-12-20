import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	deletePushSubscriptionBodySchema,
	type PushConfigResponse,
	type PushSubscriptionResponse,
	upsertPushSubscriptionBodySchema,
} from "../../../shared/notifications";
import { cfRateLimit } from "../../core/middlewares/report-guard";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";
import { PushNotConfiguredError } from "./notifications.service";

export const notificationsRouter = new Hono<AppEnv>()
	.get("/notifications/config", (c) => {
		c.header("Cache-Control", "no-store");
		return c.json<PushConfigResponse>(
			c.get("services").notifications.getPublicConfig(),
		);
	})
	.put(
		"/notifications/subscriptions",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("json", upsertPushSubscriptionBodySchema),
		async (c) => {
			try {
				const actor = c.get("actor");
				const result = await c
					.get("services")
					.notifications.upsertSubscription(c.req.valid("json"), {
						actorSessionHash: actor.sessionHash,
						userAgent: c.req.header("user-agent") ?? null,
					});
				return c.json<PushSubscriptionResponse>(result, 200);
			} catch (error) {
				if (error instanceof PushNotConfiguredError) {
					throw new HTTPException(503, {
						res: c.json<ApiErrorResponse>(
							{ error: "Notificaciones push no configuradas en el servidor." },
							503,
						),
					});
				}
				throw error;
			}
		},
	)
	.delete(
		"/notifications/subscriptions",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("json", deletePushSubscriptionBodySchema),
		async (c) => {
			await c
				.get("services")
				.notifications.removeSubscription(c.req.valid("json").endpoint);
			return c.body(null, 204);
		},
	);
