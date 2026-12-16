import { Hono } from "hono";
import { createActorModule } from "./core/actor";
import { registerErrorHandlers } from "./core/setup/app.errors";
import { applyMiddlewares } from "./core/setup/app.middlewares";
import { registerRoutes } from "./core/setup/app.router";
import type { AppEnv } from "./core/types/env";
import { createHydrometryModule } from "./modules/hydrometry/hydrometry.module";
import { createDb } from "./platform/cloudflare/db";
import { createLogger } from "./platform/cloudflare/logger";

const app = new Hono<AppEnv>();

applyMiddlewares(app);
registerRoutes(app);
registerErrorHandlers(app);

const cronLogger = createLogger(["hydrometry", "cron"]);

export type { AppType } from "./core/setup/app.router";

const worker = {
	fetch: app.fetch,
	async scheduled(
		controller: ScheduledController,
		env: Env,
		ctx: ExecutionContext,
	): Promise<void> {
		const db = createDb(env.DB);
		const hydrometry = createHydrometryModule({ db });
		const cleanupPromise = createActorModule({ db }).cleanup();
		const syncPromise = hydrometry
			.syncLatestData("cron")
			.then((result) => {
				cronLogger.info("Scheduled hydrometry sync completed", {
					cron: controller.cron,
					scheduledTime: new Date(controller.scheduledTime).toISOString(),
					status: result.status,
					succeededCount: result.succeededCount,
					failedCount: result.failedCount,
				});
			})
			.catch((error) => {
				cronLogger.error("Scheduled hydrometry sync failed", {
					cron: controller.cron,
					scheduledTime: new Date(controller.scheduledTime).toISOString(),
					error: error instanceof Error ? error.message : String(error),
				});
				throw error;
			});

		ctx.waitUntil(syncPromise);
		ctx.waitUntil(cleanupPromise);
		await syncPromise;
		await cleanupPromise;
	},
} satisfies ExportedHandler<Env>;

export default worker;
