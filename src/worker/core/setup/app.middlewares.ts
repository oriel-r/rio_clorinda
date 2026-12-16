import type { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { injectAppServices } from "../di";
import { requestContextMiddleware } from "../middlewares/request-context";
import { visitorSessionMiddleware } from "../middlewares/visitor-session";
import type { AppEnv } from "../types/env";

export function applyMiddlewares(app: Hono<AppEnv>): void {
	app.use("/api/*", secureHeaders());
	app.use("/api/*", visitorSessionMiddleware);
	app.use("/api/*", requestContextMiddleware);
	app.use("/api/*", injectAppServices);
}
