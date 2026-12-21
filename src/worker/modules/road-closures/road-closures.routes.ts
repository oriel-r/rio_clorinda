import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	createRoadClosureBodySchema,
	roadClosureIdParamSchema,
	type RoadClosureListResponse,
	type RoadClosureResponse,
	updateRoadClosureBodySchema,
} from "../../../shared/road-closures";
import { requireOperatorToken } from "../../core/middlewares/operator-auth";
import { cfRateLimit } from "../../core/middlewares/report-guard";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";
import {
	InvalidRoadClosureWindowError,
	RoadClosureConflictError,
	RoadClosureLimitReachedError,
} from "./road-closures.service";

export const roadClosuresRouter = new Hono<AppEnv>()
	.get("/road-closures", async (c) => {
		const roadClosures = await c.get("services").roadClosures.list();
		return c.json<RoadClosureListResponse>({ roadClosures });
	})
	.post(
		"/road-closures",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		requireOperatorToken,
		validate("json", createRoadClosureBodySchema),
		async (c) => {
			try {
				const closure = await c
					.get("services")
					.roadClosures.create(c.req.valid("json"));
				c.get("services").realtime.publish("road-closures");
				return c.json<RoadClosureResponse>(closure, 201);
			} catch (cause) {
				if (cause instanceof RoadClosureLimitReachedError) {
					throw new HTTPException(409, {
						res: c.json<ApiErrorResponse>(
							{ error: cause.message },
							409,
						),
						cause,
					});
				}
				if (cause instanceof RoadClosureConflictError) {
					throw new HTTPException(409, {
						res: c.json<ApiErrorResponse>(
							{ error: cause.message },
							409,
						),
						cause,
					});
				}
				if (cause instanceof InvalidRoadClosureWindowError) {
					throw new HTTPException(400, {
						res: c.json<ApiErrorResponse>(
							{ error: cause.message },
							400,
						),
						cause,
					});
				}
				throw cause;
			}
		},
	)
	.patch(
		"/road-closures/:id",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		requireOperatorToken,
		validate("param", roadClosureIdParamSchema),
		validate("json", updateRoadClosureBodySchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const patch = c.req.valid("json");
			let closure: RoadClosureResponse | null;
			try {
				closure = await c.get("services").roadClosures.update(id, patch);
			} catch (cause) {
				if (cause instanceof InvalidRoadClosureWindowError) {
					throw new HTTPException(400, {
						res: c.json<ApiErrorResponse>(
							{ error: cause.message },
							400,
						),
						cause,
					});
				}
				throw cause;
			}
			if (!closure) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			c.get("services").realtime.publish("road-closures");
			return c.json<RoadClosureResponse>(closure);
		},
	)
	.delete(
		"/road-closures/:id",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		requireOperatorToken,
		validate("param", roadClosureIdParamSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const removed = await c.get("services").roadClosures.remove(id);
			if (!removed) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			c.get("services").realtime.publish("road-closures");
			return c.body(null, 204);
		},
	);
