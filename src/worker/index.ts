import { Hono } from "hono";
import { createActorModule } from "./core/actor";
import { registerErrorHandlers } from "./core/setup/app.errors";
import { applyMiddlewares } from "./core/setup/app.middlewares";
import { registerRoutes } from "./core/setup/app.router";
import type { AppEnv, WorkerBindings } from "./core/types/env";
import { createHydrometryModule } from "./modules/hydrometry/hydrometry.module";
import {
	createMarkersModule,
	type MarkersModule,
} from "./modules/markers/markers.module";
import { isMarkerModerationMessage } from "./modules/markers/markers.moderation";
import {
	createNotificationsModule,
	type NotificationsModule,
} from "./modules/notifications/notifications.module";
import { isPushBatchQueueMessage } from "./modules/notifications/notifications.queue";
import { createRealtimeModule } from "./modules/realtime/realtime.module";
import { createSentinelModule } from "./modules/sentinel/sentinel.module";
import { createWeatherModule } from "./modules/weather/weather.module";
import { createDb, type Database } from "./platform/cloudflare/db";
import { createLogger } from "./platform/cloudflare/logger";
import { createR2MediaStorage } from "./platform/cloudflare/r2-storage";
import { getVapidConfig } from "./platform/cloudflare/web-push";

const app = new Hono<AppEnv>();

applyMiddlewares(app);
registerRoutes(app);
registerErrorHandlers(app);

const cronLogger = createLogger(["hydrometry", "cron"]);
const weatherCronLogger = createLogger(["weather", "cron"]);
const sentinelCronLogger = createLogger(["sentinel", "cron"]);
const moderationLogger = createLogger(["markers", "moderation"]);
const notificationsLogger = createLogger(["notifications", "worker"]);

export type { AppType } from "./core/setup/app.router";
export { RealtimeHub } from "./modules/realtime/realtime.hub";

function createWorkerNotificationsModule(
	env: WorkerBindings,
	db: Database,
): NotificationsModule {
	return createNotificationsModule({
		db,
		vapid: getVapidConfig(env),
		queue: env.PUSH_NOTIFICATIONS_QUEUE
			? {
					send: async (message) => {
						await env.PUSH_NOTIFICATIONS_QUEUE.send(message);
					},
					sendBatch: async (messages) => {
						await env.PUSH_NOTIFICATIONS_QUEUE.sendBatch(messages);
					},
				}
			: null,
	});
}

function createModerationModule(
	env: WorkerBindings,
	db: Database,
): MarkersModule {
	return createMarkersModule({
		db,
		storage: createR2MediaStorage(env.MEDIA),
		visionApiKey: env.GOOGLE_VISION_API_KEY,
		moderationQueue: env.IMAGE_MODERATION_QUEUE
			? {
					send: async (message) => {
						await env.IMAGE_MODERATION_QUEUE.send(message);
					},
				}
			: null,
	});
}

const worker = {
	fetch: app.fetch,
	async scheduled(
		controller: ScheduledController,
		env: Env,
		ctx: ExecutionContext,
	): Promise<void> {
		const db = createDb(env.DB);
		const hydrometry = createHydrometryModule({ db });
		const notifications = createWorkerNotificationsModule(env, db);
		const bindings: WorkerBindings = env;
		const weather = createWeatherModule({ db });
		const sentinel = createSentinelModule({
			db,
			storage: createR2MediaStorage(env.MEDIA),
			publicMediaBaseUrl: bindings.MEDIA_PUBLIC_BASE_URL,
			cdseClientId: bindings.CDSE_CLIENT_ID,
			cdseClientSecret: bindings.CDSE_CLIENT_SECRET,
		});
		const realtime = createRealtimeModule({
			namespace: env.REALTIME,
			waitUntil: (promise) => ctx.waitUntil(promise),
		});
		const cleanupPromise = createActorModule({ db }).cleanup();
		const markers = createModerationModule(env, db);
		const moderationPromise = markers
			.sweepPendingModeration()
			.then((result) => {
				if (result.requeued === 0 && result.purged === 0) {
					return;
				}
				if (result.purged > 0) {
					realtime.publish("markers");
				}
				moderationLogger.info("Pending marker moderation swept", {
					requeued: result.requeued,
					purged: result.purged,
				});
			})
			.catch((error) => {
				moderationLogger.error("Pending marker moderation sweep failed", {
					error: error instanceof Error ? error.message : String(error),
				});
			});
		const followUpPromise = markers
			.listDueFollowUpCandidates()
			.then(async (candidates) => {
				const result = await notifications.dispatchMarkerFollowUps(
					candidates,
					(candidate, nowIso) =>
						markers.claimFollowUpDispatch(
							candidate.id,
							candidate.followUpCount,
							nowIso,
						),
				);
				if (result.dispatchedMarkers === 0) {
					return;
				}
				notificationsLogger.info("Scheduled marker follow-ups dispatched", {
					dispatchedMarkers: result.dispatchedMarkers,
					enqueuedBatches: result.enqueuedBatches,
					enqueuedSubscriptions: result.enqueuedSubscriptions,
				});
			})
			.catch((error) => {
				notificationsLogger.error(
					"Scheduled marker follow-up push dispatch failed",
					{
						error: error instanceof Error ? error.message : String(error),
					},
				);
			});
		const syncPromise = hydrometry
			.runScheduledSync()
			.then(async (result) => {
				if (result === null) {
					cronLogger.info("Scheduled hydrometry sync skipped; no sources due", {
						cron: controller.cron,
						scheduledTime: new Date(controller.scheduledTime).toISOString(),
					});
					return;
				}
				realtime.publish("hydrometry");
				try {
					const snapshot = await hydrometry.getSnapshot();
					await notifications.dispatchHydrometrySnapshot(snapshot);
				} catch (error) {
					notificationsLogger.error("Scheduled hydrometry push dispatch failed", {
						error: error instanceof Error ? error.message : String(error),
					});
				}
				cronLogger.info("Scheduled hydrometry sync completed", {
					cron: controller.cron,
					scheduledTime: new Date(controller.scheduledTime).toISOString(),
					status: result.status,
					succeededCount: result.succeededCount,
					failedCount: result.failedCount,
					sourceIds: result.sourceIds,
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

		const weatherSyncPromise = weather
			.runScheduledSync()
			.then((result) => {
				if (result === null) {
					weatherCronLogger.info(
						"Scheduled weather sync skipped; no sources due",
						{
							cron: controller.cron,
							scheduledTime: new Date(controller.scheduledTime).toISOString(),
						},
					);
					return;
				}
				realtime.publish("weather");
				weatherCronLogger.info("Scheduled weather sync completed", {
					cron: controller.cron,
					scheduledTime: new Date(controller.scheduledTime).toISOString(),
					status: result.status,
					succeededCount: result.succeededCount,
					failedCount: result.failedCount,
					sourceIds: result.sourceIds,
				});
			})
			.catch((error) => {
				weatherCronLogger.error("Scheduled weather sync failed", {
					cron: controller.cron,
					scheduledTime: new Date(controller.scheduledTime).toISOString(),
					error: error instanceof Error ? error.message : String(error),
				});
			});

		const sentinelSyncPromise = sentinel
			.runScheduledSync()
			.then((result) => {
				if (result === null) {
					return;
				}
				if (result.addedCount > 0 || result.prunedCount > 0) {
					realtime.publish("sentinel");
				}
				sentinelCronLogger.info("Scheduled Sentinel sync completed", {
					cron: controller.cron,
					scheduledTime: new Date(controller.scheduledTime).toISOString(),
					status: result.status,
					addedCount: result.addedCount,
					prunedCount: result.prunedCount,
					sensorsProcessed: result.sensorsProcessed,
					errorCount: result.errors.length,
				});
			})
			.catch((error) => {
				sentinelCronLogger.error("Scheduled Sentinel sync failed", {
					cron: controller.cron,
					scheduledTime: new Date(controller.scheduledTime).toISOString(),
					error: error instanceof Error ? error.message : String(error),
				});
			});

		ctx.waitUntil(syncPromise);
		ctx.waitUntil(weatherSyncPromise);
		ctx.waitUntil(sentinelSyncPromise);
		ctx.waitUntil(cleanupPromise);
		ctx.waitUntil(moderationPromise);
		ctx.waitUntil(followUpPromise);
		await syncPromise;
		await weatherSyncPromise;
		await sentinelSyncPromise;
		await cleanupPromise;
		await moderationPromise;
		await followUpPromise;
	},
	async queue(
		batch: MessageBatch,
		env: Env,
		ctx: ExecutionContext,
	): Promise<void> {
		const db = createDb(env.DB);
		let moderation: MarkersModule | null = null;
		let notifications: NotificationsModule | null = null;
		const realtime = createRealtimeModule({
			namespace: env.REALTIME,
			waitUntil: (promise) => ctx.waitUntil(promise),
		});
		let failed = 0;
		for (const message of batch.messages) {
			if (isPushBatchQueueMessage(message.body)) {
				notifications ??= createWorkerNotificationsModule(env, db);
				try {
					const result = await notifications.processPushBatch(message.body);
					if (result.outcome === "retry_all") {
						message.retry();
					} else {
						message.ack();
					}
				} catch (error) {
					notificationsLogger.error("Push notification batch processing failed", {
						attempts: message.attempts,
						error: error instanceof Error ? error.message : String(error),
					});
					message.retry();
				}
				continue;
			}
			if (!isMarkerModerationMessage(message.body)) {
				moderationLogger.warn("Skipping unknown queue message", {
					messageId: message.id,
				});
				continue;
			}
			moderation ??= createModerationModule(env, db);
			try {
				const outcome = await moderation.moderatePendingMarker(
					message.body.markerId,
				);
				if (outcome !== "skipped") {
					realtime.publish("markers");
				}
				moderationLogger.info("Marker moderation finished", {
					markerId: message.body.markerId,
					outcome,
				});
			} catch (error) {
				failed += 1;
				// Approved markers are idempotent, so retrying the whole batch is safe.
				moderationLogger.error("Marker moderation attempt failed", {
					markerId: message.body.markerId,
					attempts: message.attempts,
					error: error instanceof Error ? error.message : String(error),
				});
			}
		}
		if (failed > 0) {
			throw new Error(`Marker moderation failed for ${failed} message(s)`);
		}
	},
} satisfies ExportedHandler<Env>;

export default worker;
