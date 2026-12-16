import { Hono } from "hono";
import type { HydrometrySnapshotResponse } from "../../../shared/api";
import type { AppEnv } from "../../core/types/env";

export const hydrometryRouter = new Hono<AppEnv>().get(
	"/hydrometry/snapshot",
	async (c) => {
		const services = c.get("services");
		const snapshot = await services.hydrometry.getSnapshot();
		const refreshPromise = services.hydrometry
			.refreshDueSourcesIfStale()
			.then((result) => {
				if (result !== null) {
					services.realtime.publish("hydrometry");
				}
				return result;
			})
			.catch(() => null);
		try {
			c.executionCtx.waitUntil(refreshPromise);
		} catch {
			void refreshPromise;
		}
		c.header("Cache-Control", "no-store");
		return c.json<HydrometrySnapshotResponse>(snapshot);
	},
);
