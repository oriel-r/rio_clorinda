import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	createMarkerBodySchema,
	type MarkerListResponse,
	type MarkerResponse,
	markerIdParamSchema,
	markerImageParamSchema,
	updateMarkerBodySchema,
} from "../../../shared/markers";
import { validate } from "../../core/middlewares/validate";
import { MARKER_IMAGE_CACHE_CONTROL } from "../../platform/cloudflare/r2-storage";
import type { AppEnv } from "../../core/types/env";
import {
	InvalidMarkerImageError,
	InvalidMarkerStatusError,
	MarkerLimitReachedError,
} from "./markers.service";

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
			if (cause instanceof InvalidMarkerImageError) {
				throw new HTTPException(400, {
					res: c.json<ApiErrorResponse>(
						{ error: "Invalid marker image" },
						400,
					),
					cause,
				});
			}
			throw cause;
		}
	})
	.get(
		"/markers/:id/images/:imageId",
		validate("param", markerImageParamSchema),
		async (c) => {
			const { id, imageId } = c.req.valid("param");
			const result = await c
				.get("services")
				.markers.getImageContent(id, imageId);
			if (!result) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			const headers: Record<string, string> = {
				"Content-Type": result.image.contentType,
				"Cache-Control": MARKER_IMAGE_CACHE_CONTROL,
				"Content-Length": String(result.object.size),
			};
			if (result.object.etag) {
				headers.ETag = result.object.etag;
			}
			return c.body(result.object.body, 200, headers);
		},
	)
	.patch(
		"/markers/:id",
		validate("param", markerIdParamSchema),
		validate("json", updateMarkerBodySchema),
		async (c) => {
			const { id } = c.req.valid("param");
			let marker;
			try {
				marker = await c
					.get("services")
					.markers.update(id, c.req.valid("json"));
			} catch (cause) {
				if (cause instanceof InvalidMarkerStatusError) {
					throw new HTTPException(400, {
						res: c.json<ApiErrorResponse>(
							{ error: "Invalid marker status" },
							400,
						),
						cause,
					});
				}
				throw cause;
			}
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
