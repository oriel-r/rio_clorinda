import { Hono } from "hono";
import type { HydrometrySnapshotResponse } from "../../../shared/api";
import type { AppEnv } from "../../core/types/env";

export const hydrometryRouter = new Hono<AppEnv>().get(
	"/hydrometry/snapshot",
	async (c) => {
		const snapshot = await c.get("services").hydrometry.getSnapshot();
		c.header("Cache-Control", "no-store");
		return c.json<HydrometrySnapshotResponse>(snapshot);
	},
);
