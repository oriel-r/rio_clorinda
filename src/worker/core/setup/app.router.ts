import type { Hono } from "hono";
import { hydrometryRouter } from "../../modules/hydrometry/hydrometry.routes";
import { markersRouter } from "../../modules/markers/markers.routes";
import { systemRouter } from "../../modules/system/system.routes";
import type { AppEnv } from "../types/env";

export function registerRoutes(app: Hono<AppEnv>) {
	return app
		.route("/api", systemRouter)
		.route("/api", hydrometryRouter)
		.route("/api", markersRouter);
}

export type AppType = ReturnType<typeof registerRoutes>;
