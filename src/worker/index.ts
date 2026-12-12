import { Hono } from "hono";
import { registerErrorHandlers } from "./core/setup/app.errors";
import { applyMiddlewares } from "./core/setup/app.middlewares";
import { registerRoutes } from "./core/setup/app.router";
import type { AppEnv } from "./core/types/env";

const app = new Hono<AppEnv>();

applyMiddlewares(app);
registerRoutes(app);
registerErrorHandlers(app);

export type { AppType } from "./core/setup/app.router";
export default app;
