import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	createMarkerBodySchema,
	humanVerificationRequestSchema,
	type HumanVerificationResponse,
	type MarkerListResponse,
	type MarkerResponse,
	markerIdParamSchema,
	markerImageParamSchema,
	reportPreflightRequestSchema,
	type ReportPreflightResponse,
	respondMarkerFollowUpBodySchema,
	submitMarkerResolutionBodySchema,
	updateMarkerBodySchema,
} from "../../../shared/markers";
import {
	cfRateLimit,
	enforceActorGuard,
	recordActorActivity,
} from "../../core/middlewares/report-guard";
import { validate } from "../../core/middlewares/validate";
import { createLogger } from "../../platform/cloudflare/logger";
import { MARKER_IMAGE_CACHE_CONTROL } from "../../platform/cloudflare/r2-storage";
import type { AppEnv } from "../../core/types/env";
import { MARKER_MODERATION_MESSAGE_KIND } from "./markers.moderation";
import {
	InvalidMarkerImageError,
	InvalidMarkerStatusError,
	MarkerInReviewError,
	MarkerLimitReachedError,
	MarkerNotOwnedError,
} from "./markers.service";

const markersLogger = createLogger(["api", "markers"]);

export const markersRouter = new Hono<AppEnv>()
	.get("/markers", async (c) => {
		const response = await c
			.get("services")
			.markers.list(c.get("actor").sessionHash);
		return c.json<MarkerListResponse>(response);
	})
	.post(
		"/markers/preflight",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("json", reportPreflightRequestSchema),
		async (c) => {
			const decision = await c
				.get("services")
				.actor.evaluate("marker_insert", c.get("actor"));
			if (decision.action === "limit") {
				return c.json<ReportPreflightResponse>({
					action: "limit",
					retryAfterSeconds: decision.retryAfterSeconds,
				});
			}
			return c.json<ReportPreflightResponse>({ action: decision.action });
		},
	)
	.post(
		"/markers/human-verification",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("json", humanVerificationRequestSchema),
		async (c) => {
			const { turnstileToken } = c.req.valid("json");
			const actorService = c.get("services").actor;
			const verified = await actorService.verifyHuman(turnstileToken, {
				remoteIp: c.req.header("cf-connecting-ip"),
				expectedHostname: new URL(c.req.url).hostname,
			});
			if (verified === "rejected") {
				throw new HTTPException(400, {
					res: c.json<ApiErrorResponse>(
						{
							error: "No pudimos verificar que sos una persona. Probá de nuevo.",
							code: "captcha_failed",
						},
						400,
					),
				});
			}
			const captchaUntil = await actorService.grantCaptcha(c.get("actor"));
			return c.json<HumanVerificationResponse>({
				verifiedUntil: new Date(captchaUntil).toISOString(),
			});
		},
	)
	.post(
		"/markers",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("json", createMarkerBodySchema),
		enforceActorGuard("marker_insert"),
		async (c) => {
			try {
				const marker = await c
					.get("services")
					.markers.create(c.req.valid("json"), c.get("actor").sessionHash);
				await recordActorActivity(c, "marker_insert");
				if (marker.moderationStatus !== "pending") {
					c.get("services").realtime.publish("markers");
				}
				if (marker.moderationStatus === "pending") {
					const queue = c.env.IMAGE_MODERATION_QUEUE;
					if (!queue) {
						markersLogger.warn(
							"Marker awaiting moderation without a queue binding",
							{ markerId: marker.id },
						);
					} else {
						try {
							await queue.send({
								kind: MARKER_MODERATION_MESSAGE_KIND,
								markerId: marker.id,
							});
						} catch (cause) {
							// The scheduled sweep re-enqueues stale pending markers.
							markersLogger.warn("Failed to enqueue marker moderation", {
								markerId: marker.id,
								error:
									cause instanceof Error ? cause.message : String(cause),
							});
						}
					}
				}
				return c.json<MarkerResponse>(marker, 201);
			} catch (cause) {
				if (cause instanceof MarkerLimitReachedError) {
					throw new HTTPException(409, {
						res: c.json<ApiErrorResponse>(
							{ error: "Marker limit reached" },
							409,
						),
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
		},
	)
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
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("param", markerIdParamSchema),
		validate("json", updateMarkerBodySchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const patch = c.req.valid("json");
			let marker;
			try {
				marker = await c
					.get("services")
					.markers.update(id, patch, c.get("actor").sessionHash);
			} catch (cause) {
				if (cause instanceof MarkerNotOwnedError) {
					throw new HTTPException(403, {
						res: c.json<ApiErrorResponse>(
							{
								error: "Solo quien creó el punto puede moverlo.",
								code: "marker_not_owned",
							},
							403,
						),
						cause,
					});
				}
				if (cause instanceof MarkerInReviewError) {
					throw new HTTPException(409, {
						res: c.json<ApiErrorResponse>(
							{
								error: cause.message,
								code: "marker_in_review",
							},
							409,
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
			await recordActorActivity(c, "marker_modify");
			c.get("services").realtime.publish("markers");
			return c.json<MarkerResponse>(marker);
		},
	)
	.post(
		"/markers/:id/resolution",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("param", markerIdParamSchema),
		validate("json", submitMarkerResolutionBodySchema),
		enforceActorGuard("marker_modify"),
		async (c) => {
			const { id } = c.req.valid("param");
			const body = c.req.valid("json");
			let marker;
			try {
				marker = await c
					.get("services")
					.markers.submitResolution(id, body, c.get("actor").sessionHash);
			} catch (cause) {
				if (cause instanceof InvalidMarkerImageError) {
					throw new HTTPException(400, {
						res: c.json<ApiErrorResponse>(
							{ error: "Invalid marker image" },
							400,
						),
						cause,
					});
				}
				if (cause instanceof InvalidMarkerStatusError) {
					throw new HTTPException(400, {
						res: c.json<ApiErrorResponse>(
							{ error: "Invalid marker status" },
							400,
						),
						cause,
					});
				}
				if (cause instanceof MarkerInReviewError) {
					throw new HTTPException(409, {
						res: c.json<ApiErrorResponse>(
							{
								error: cause.message,
								code: "marker_in_review",
							},
							409,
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
			await recordActorActivity(c, "marker_modify");
			c.get("services").realtime.publish("markers");
			return c.json<MarkerResponse>(marker, 200);
		},
	)
	.post(
		"/markers/:id/follow-up",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("param", markerIdParamSchema),
		validate("json", respondMarkerFollowUpBodySchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { action } = c.req.valid("json");
			let marker;
			try {
				marker = await c
					.get("services")
					.markers.respondFollowUp(id, action, c.get("actor").sessionHash);
			} catch (cause) {
				if (cause instanceof MarkerNotOwnedError) {
					throw new HTTPException(403, {
						res: c.json<ApiErrorResponse>(
							{
								error: "Solo quien creó el punto puede responder el seguimiento.",
								code: "marker_not_owned",
							},
							403,
						),
						cause,
					});
				}
				if (cause instanceof MarkerInReviewError) {
					throw new HTTPException(409, {
						res: c.json<ApiErrorResponse>(
							{
								error: cause.message,
								code: "marker_in_review",
							},
							409,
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
			if (action === "still_active") {
				c.get("services").realtime.publish("markers");
			}
			return c.json<MarkerResponse>(marker, 200);
		},
	)
	.delete(
		"/markers/:id",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("param", markerIdParamSchema),
		enforceActorGuard("marker_modify"),
		async (c) => {
			const { id } = c.req.valid("param");
			let removed: boolean;
			try {
				removed = await c
					.get("services")
					.markers.remove(id, c.get("actor").sessionHash);
			} catch (cause) {
				if (cause instanceof MarkerNotOwnedError) {
					throw new HTTPException(403, {
						res: c.json<ApiErrorResponse>(
							{
								error: "Solo quien creó el punto puede eliminarlo.",
								code: "marker_not_owned",
							},
							403,
						),
						cause,
					});
				}
				if (cause instanceof MarkerInReviewError) {
					throw new HTTPException(409, {
						res: c.json<ApiErrorResponse>(
							{
								error: cause.message,
								code: "marker_in_review",
							},
							409,
						),
						cause,
					});
				}
				throw cause;
			}
			if (!removed) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			await recordActorActivity(c, "marker_modify");
			c.get("services").realtime.publish("markers");
			return c.body(null, 204);
		},
	);
