import type { Hono } from "hono";
import { evacuationCentersRouter } from "../../modules/evacuation-centers/evacuation-centers.routes";
import { hydrometryRouter } from "../../modules/hydrometry/hydrometry.routes";
import { markersRouter } from "../../modules/markers/markers.routes";
import { mediaRouter } from "../../modules/media/media.routes";
import { notificationsRouter } from "../../modules/notifications/notifications.routes";
import { pumpingStationsRouter } from "../../modules/pumping-stations/pumping-stations.routes";
import { realtimeRouter } from "../../modules/realtime/realtime.routes";
import { roadClosuresRouter } from "../../modules/road-closures/road-closures.routes";
import { sentinelRouter } from "../../modules/sentinel/sentinel.routes";
import { systemRouter } from "../../modules/system/system.routes";
import { weatherRouter } from "../../modules/weather/weather.routes";
import type { AppEnv } from "../types/env";

export function registerRoutes(app: Hono<AppEnv>) {
	return app
		.route("/api", systemRouter)
		.route("/api", hydrometryRouter)
		.route("/api", weatherRouter)
		.route("/api", sentinelRouter)
		.route("/api", markersRouter)
		.route("/api", pumpingStationsRouter)
		.route("/api", evacuationCentersRouter)
		.route("/api", roadClosuresRouter)
		.route("/api", mediaRouter)
		.route("/api", notificationsRouter)
		.route("/api", realtimeRouter);
}

export type AppType = ReturnType<typeof registerRoutes>;
