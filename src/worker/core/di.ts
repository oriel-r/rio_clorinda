import { defineMiddleware } from "hono/handler";
import {
	createHydrometryModule,
	type HydrometryModule,
} from "../modules/hydrometry/hydrometry.module";
import {
	createMarkersModule,
	type MarkersModule,
} from "../modules/markers/markers.module";
import {
	createSystemModule,
	type SystemModule,
} from "../modules/system/system.module";
import { createDb, type Database } from "../platform/cloudflare/db";
import type { AppEnv, AppServices } from "./types/env";

export const injectAppServices = defineMiddleware<AppEnv>(async (c, next) => {
	let db: Database | undefined;
	let systemModule: SystemModule | undefined;
	let hydrometryModule: HydrometryModule | undefined;
	let markersModule: MarkersModule | undefined;

	const getDb = (): Database => {
		db ??= createDb(c.env.DB);
		return db;
	};

	const services: AppServices = {
		get system() {
			systemModule ??= createSystemModule({ db: getDb() });
			return systemModule;
		},
		get hydrometry() {
			hydrometryModule ??= createHydrometryModule({ db: getDb() });
			return hydrometryModule;
		},
		get markers() {
			markersModule ??= createMarkersModule({ db: getDb() });
			return markersModule;
		},
	};

	c.set("services", services);
	await next();
});
