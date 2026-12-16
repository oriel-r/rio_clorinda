import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	presignedUploadRequestSchema,
	type PresignedUploadResponse,
} from "../../../shared/media";
import {
	cfRateLimit,
	enforceActorGuard,
	recordActorActivity,
} from "../../core/middlewares/report-guard";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";
import { MediaNotConfiguredError } from "./media.service";

export const mediaRouter = new Hono<AppEnv>().post(
	"/media/presign",
	cfRateLimit("actor"),
	cfRateLimit("ip"),
	validate("json", presignedUploadRequestSchema),
	enforceActorGuard("media_presign"),
	async (c) => {
		const input = c.req.valid("json");
		try {
			const result = await c.get("services").media.requestUploads(input);
			await recordActorActivity(c, "media_presign", input.items.length);
			return c.json<PresignedUploadResponse>(result, 201);
		} catch (cause) {
			if (cause instanceof MediaNotConfiguredError) {
				throw new HTTPException(503, {
					res: c.json<ApiErrorResponse>(
						{ error: "Media uploads unavailable" },
						503,
					),
					cause,
				});
			}
			throw cause;
		}
	},
);
