import { defineMiddleware } from "hono/handler";
import {
	createSystemModule,
	type SystemModule,
} from "../modules/system/system.module";
import type { AppEnv, AppServices } from "./types/env";

export const injectAppServices = defineMiddleware<AppEnv>(async (c, next) => {
	let systemModule: SystemModule | undefined;

	const services: AppServices = {
		get system() {
			systemModule ??= createSystemModule();
			return systemModule;
		},
	};

	c.set("services", services);
	await next();
});
