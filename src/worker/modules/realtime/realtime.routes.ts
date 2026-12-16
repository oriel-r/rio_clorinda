import { Hono } from "hono";
import type { ApiErrorResponse } from "../../../shared/api";
import type { AppEnv } from "../../core/types/env";

function isSameOriginUpgrade(request: Request): boolean {
	const origin = request.headers.get("origin");
	if (!origin) {
		return false;
	}
	try {
		return new URL(origin).host === new URL(request.url).host;
	} catch {
		return false;
	}
}

export const realtimeRouter = new Hono<AppEnv>().get(
	"/realtime/ws",
	async (c) => {
		if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
			return c.json<ApiErrorResponse>(
				{ error: "Expected WebSocket upgrade", path: c.req.path },
				426,
			);
		}
		if (!isSameOriginUpgrade(c.req.raw)) {
			return c.json<ApiErrorResponse>(
				{ error: "Forbidden", path: c.req.path },
				403,
			);
		}
		const response = await c
			.get("services")
			.realtime.connect(c.req.raw)
			.catch(() => new Response("Realtime unavailable", { status: 503 }));
		if (!response.ok && response.status !== 101) {
			return c.json<ApiErrorResponse>(
				{ error: "Realtime unavailable", path: c.req.path },
				503,
			);
		}
		return response;
	},
);
