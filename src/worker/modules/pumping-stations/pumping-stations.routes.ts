import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import {
	type PumpingStationHistoryResponse,
	type PumpingStationListResponse,
	type PumpingStationResponse,
	pumpingStationIdParamSchema,
	updatePumpingStationBodySchema,
} from "../../../shared/pumping-stations";
import {
	cfRateLimit,
	enforceActorGuard,
	recordActorActivity,
} from "../../core/middlewares/report-guard";
import { validate } from "../../core/middlewares/validate";
import type { AppEnv } from "../../core/types/env";

export const pumpingStationsRouter = new Hono<AppEnv>()
	.get("/pumping-stations", async (c) => {
		const pumpingStations = await c.get("services").pumpingStations.list();
		return c.json<PumpingStationListResponse>({ pumpingStations });
	})
	.get(
		"/pumping-stations/:id/history",
		validate("param", pumpingStationIdParamSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const events = await c.get("services").pumpingStations.listHistory(id);
			if (!events) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			return c.json<PumpingStationHistoryResponse>({ events });
		},
	)
	.patch(
		"/pumping-stations/:id",
		cfRateLimit("actor"),
		cfRateLimit("ip"),
		validate("param", pumpingStationIdParamSchema),
		validate("json", updatePumpingStationBodySchema),
		enforceActorGuard("station_status"),
		async (c) => {
			const { id } = c.req.valid("param");
			const { status } = c.req.valid("json");
			const station = await c
				.get("services")
				.pumpingStations.updateStatus(id, status);
			if (!station) {
				throw new HTTPException(404, {
					res: c.json<ApiErrorResponse>(
						{ error: "Not Found", path: c.req.path },
						404,
					),
				});
			}
			await recordActorActivity(c, "station_status");
			c.get("services").realtime.publish("pumping-stations");
			return c.json<PumpingStationResponse>(station);
		},
	);
