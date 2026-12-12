import type { Hono } from "hono";
import { systemRouter } from "../../modules/system/system.routes";
import type { AppEnv } from "../types/env";

export function registerRoutes(app: Hono<AppEnv>) {
	return app.route("/api", systemRouter);
}

export type AppType = ReturnType<typeof registerRoutes>;
