import { Hono } from "hono";
import type { WeatherSnapshotResponse } from "../../../shared/api";
import type { AppEnv } from "../../core/types/env";

export const weatherRouter = new Hono<AppEnv>().get(
	"/weather/snapshot",
	async (c) => {
		const services = c.get("services");
		const snapshot = await services.weather.getSnapshot();
		const refreshPromise = services.weather
			.refreshDueSourcesIfStale()
			.then((result) => {
				if (result !== null) {
					services.realtime.publish("weather");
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
		return c.json<WeatherSnapshotResponse>(snapshot);
	},
);
