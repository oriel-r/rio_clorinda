import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	createMarkerBodySchema,
	type MarkerListResponse,
	type MarkerResponse,
	markerIdParamSchema,
	updateMarkerBodySchema,
} from "../../../shared/markers";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";
import { MarkerLimitReachedError } from "./markers.service";

export const markersRouter = new Hono<AppEnv>()
	.get("/markers", async (c) => {
		const markers = await c.get("services").markers.list();
		return c.json<MarkerListResponse>({ markers });
	})
	.post("/markers", validate("json", createMarkerBodySchema), async (c) => {
		try {
			const marker = await c
				.get("services")
				.markers.create(c.req.valid("json"));
			return c.json<MarkerResponse>(marker, 201);
		} catch (cause) {
			if (cause instanceof MarkerLimitReachedError) {
				throw new HTTPException(409, {
					res: c.json<ApiErrorResponse>({ error: "Marker limit reached" }, 409),
					cause,
				});
			}
			throw cause;
		}
	})
	.patch(
		"/markers/:id",
		validate("param", markerIdParamSchema),
		validate("json", updateMarkerBodySchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const marker = await c
				.get("services")
				.markers.move(id, c.req.valid("json"));
			if (!marker) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			return c.json<MarkerResponse>(marker);
		},
	)
	.delete("/markers/:id", validate("param", markerIdParamSchema), async (c) => {
		const { id } = c.req.valid("param");
		const removed = await c.get("services").markers.remove(id);
		if (!removed) {
			throw new HTTPException(404, {
				res: c.json<ApiErrorResponse>(
					{ error: "Not Found", path: c.req.path },
					404,
				),
			});
		}
		return c.body(null, 204);
	});
