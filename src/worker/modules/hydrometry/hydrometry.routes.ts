import { Hono } from "hono";
import type { HydrometrySnapshotResponse } from "../../../shared/api";
import type { AppEnv } from "../../core/types/env";
import { createLogger } from "../../platform/cloudflare/logger";

const notificationsLogger = createLogger(["notifications", "hydrometry"]);

export const hydrometryRouter = new Hono<AppEnv>().get(
	"/hydrometry/snapshot",
	async (c) => {
		const services = c.get("services");
		const snapshot = await services.hydrometry.getSnapshot();
		const refreshPromise = services.hydrometry
			.refreshDueSourcesIfStale()
			.then(async (result) => {
				if (result !== null) {
					services.realtime.publish("hydrometry");
					try {
						const freshSnapshot = await services.hydrometry.getSnapshot();
						await services.notifications.dispatchHydrometrySnapshot(
							freshSnapshot,
						);
					} catch (error) {
						notificationsLogger.error(
							"Hydrometry push dispatch after stale refresh failed",
							{
								error: error instanceof Error ? error.message : String(error),
							},
						);
					}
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
