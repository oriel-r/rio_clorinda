import type { Hono } from "hono";
import { hydrometryRouter } from "../../modules/hydrometry/hydrometry.routes";
import { markersRouter } from "../../modules/markers/markers.routes";
import { mediaRouter } from "../../modules/media/media.routes";
import { pumpingStationsRouter } from "../../modules/pumping-stations/pumping-stations.routes";
import { realtimeRouter } from "../../modules/realtime/realtime.routes";
import { systemRouter } from "../../modules/system/system.routes";
import type { AppEnv } from "../types/env";

export function registerRoutes(app: Hono<AppEnv>) {
	return app
		.route("/api", systemRouter)
		.route("/api", hydrometryRouter)
		.route("/api", markersRouter)
		.route("/api", pumpingStationsRouter)
		.route("/api", mediaRouter)
		.route("/api", realtimeRouter);
}

export type AppType = ReturnType<typeof registerRoutes>;
