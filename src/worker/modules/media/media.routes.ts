import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	presignedUploadRequestSchema,
	type PresignedUploadResponse,
} from "../../../shared/media";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";
import { MediaNotConfiguredError } from "./media.service";

export const mediaRouter = new Hono<AppEnv>().post(
	"/media/presign",
	validate("json", presignedUploadRequestSchema),
	async (c) => {
		try {
			const result = await c
				.get("services")
				.media.requestUploads(c.req.valid("json"));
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
