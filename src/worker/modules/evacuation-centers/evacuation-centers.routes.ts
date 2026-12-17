import { Hono } from "hono";
import type { EvacuationCenterListResponse } from "../../../shared/evacuation-centers";
import type { AppEnv } from "../../core/types/env";

export const evacuationCentersRouter = new Hono<AppEnv>().get(
	"/evacuation-centers",
	async (c) => {
		const evacuationCenters = await c.get("services").evacuationCenters.list();
		return c.json<EvacuationCenterListResponse>({ evacuationCenters });
	},
);
