import { Hono } from "hono";
import type { AppEnv } from "../../core/types/env";

export const systemRouter = new Hono<AppEnv>()
	.get("/health", (c) => c.json(c.get("services").system.getHealth()))
	.get("/hello", (c) => c.json(c.get("services").system.getHello()));
