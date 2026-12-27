import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	sentinelScanIdParamSchema,
	type SentinelSnapshotResponse,
	type SentinelSyncResponse,
} from "../../../shared/sentinel";
import { requireOperatorToken } from "../../core/middlewares/operator-auth";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";

const SENTINEL_IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";

export const sentinelRouter = new Hono<AppEnv>()
	.get("/sentinel/snapshot", async (c) => {
		const services = c.get("services");
		const snapshot = await services.sentinel.getSnapshot();

		const refreshPromise = services.sentinel
			.refreshDueSourcesIfStale()
			.then((result) => {
				if (result && (result.addedCount > 0 || result.prunedCount > 0)) {
					services.realtime.publish("sentinel");
				}
				return result;
			})
			.catch(() => null);
		try {
			c.executionCtx.waitUntil(refreshPromise);
		} catch {
			void refreshPromise;
		}

		c.header("Cache-Control", "no-store");
		return c.json<SentinelSnapshotResponse>(snapshot);
	})
	.get(
		"/sentinel/scans/:id/image",
		validate("param", sentinelScanIdParamSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const image = await c.get("services").sentinel.getScanImage(id);

			if (!image) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}

			const headers: Record<string, string> = {
				"Content-Type": image.contentType,
				"Cache-Control": SENTINEL_IMAGE_CACHE_CONTROL,
				"Content-Length": String(image.size),
			};
			if (image.etag) {
				headers.ETag = image.etag;
			}
			return c.body(image.body, 200, headers);
		},
	)
	.post("/sentinel/sync", requireOperatorToken, async (c) => {
		const services = c.get("services");
		const result = await services.sentinel.runManualSync();
		if (result.addedCount > 0 || result.prunedCount > 0) {
			services.realtime.publish("sentinel");
		}
		return c.json<SentinelSyncResponse>(result, 200);
	});
