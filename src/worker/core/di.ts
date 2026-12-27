import { defineMiddleware } from "hono/handler";
import {
	createEvacuationCentersModule,
	type EvacuationCentersModule,
} from "../modules/evacuation-centers/evacuation-centers.module";
import {
	createHydrometryModule,
	type HydrometryModule,
} from "../modules/hydrometry/hydrometry.module";
import {
	createMarkersModule,
	type MarkersModule,
} from "../modules/markers/markers.module";
import {
	createMediaModule,
	type MediaModule,
} from "../modules/media/media.module";
import {
	createNotificationsModule,
	type NotificationsModule,
} from "../modules/notifications/notifications.module";
import {
	createPumpingStationsModule,
	type PumpingStationsModule,
} from "../modules/pumping-stations/pumping-stations.module";
import {
	createRealtimeModule,
	type RealtimeModule,
} from "../modules/realtime/realtime.module";
import {
	createRoadClosuresModule,
	type RoadClosuresModule,
} from "../modules/road-closures/road-closures.module";
import {
	createSentinelModule,
	type SentinelModule,
} from "../modules/sentinel/sentinel.module";
import {
	createSystemModule,
	type SystemModule,
} from "../modules/system/system.module";
import {
	createWeatherModule,
	type WeatherModule,
} from "../modules/weather/weather.module";
import { createActorModule, type ActorModule } from "./actor";
import { createDb, type Database } from "../platform/cloudflare/db";
import {
	createR2UploadPresigner,
	getR2PresignerConfig,
} from "../platform/cloudflare/r2-presigner";
import { createR2MediaStorage } from "../platform/cloudflare/r2-storage";
import { getVapidConfig } from "../platform/cloudflare/web-push";
import type { AppEnv, AppServices } from "./types/env";

export const injectAppServices = defineMiddleware<AppEnv>(async (c, next) => {
	let db: Database | undefined;
	let actorModule: ActorModule | undefined;
	let systemModule: SystemModule | undefined;
	let hydrometryModule: HydrometryModule | undefined;
	let markersModule: MarkersModule | undefined;
	let mediaModule: MediaModule | undefined;
	let notificationsModule: NotificationsModule | undefined;
	let pumpingStationsModule: PumpingStationsModule | undefined;
	let evacuationCentersModule: EvacuationCentersModule | undefined;
	let roadClosuresModule: RoadClosuresModule | undefined;
	let realtimeModule: RealtimeModule | undefined;
	let sentinelModule: SentinelModule | undefined;
	let weatherModule: WeatherModule | undefined;

	const getDb = (): Database => {
		db ??= createDb(c.env.DB);
		return db;
	};

	const services: AppServices = {
		get actor() {
			actorModule ??= createActorModule({
				db: getDb(),
				turnstileSecretKey: c.env.TURNSTILE_SECRET_KEY,
			});
			return actorModule;
		},
		get system() {
			systemModule ??= createSystemModule({ db: getDb() });
			return systemModule;
		},
		get hydrometry() {
			hydrometryModule ??= createHydrometryModule({ db: getDb() });
			return hydrometryModule;
		},
		get weather() {
			weatherModule ??= createWeatherModule({ db: getDb() });
			return weatherModule;
		},
		get sentinel() {
			sentinelModule ??= createSentinelModule({
				db: getDb(),
				storage: createR2MediaStorage(c.env.MEDIA),
				publicMediaBaseUrl: c.env.MEDIA_PUBLIC_BASE_URL,
				cdseClientId: c.env.CDSE_CLIENT_ID,
				cdseClientSecret: c.env.CDSE_CLIENT_SECRET,
			});
			return sentinelModule;
		},
		get markers() {
			markersModule ??= createMarkersModule({
				db: getDb(),
				storage: createR2MediaStorage(c.env.MEDIA),
				publicMediaBaseUrl: c.env.MEDIA_PUBLIC_BASE_URL,
				visionApiKey: c.env.GOOGLE_VISION_API_KEY,
			});
			return markersModule;
		},
		get pumpingStations() {
			pumpingStationsModule ??= createPumpingStationsModule({ db: getDb() });
			return pumpingStationsModule;
		},
		get evacuationCenters() {
			evacuationCentersModule ??= createEvacuationCentersModule({ db: getDb() });
			return evacuationCentersModule;
		},
		get roadClosures() {
			roadClosuresModule ??= createRoadClosuresModule({ db: getDb() });
			return roadClosuresModule;
		},
		get media() {
			const presignerConfig = getR2PresignerConfig({
				accountId: c.env.R2_ACCOUNT_ID,
				accessKeyId: c.env.R2_ACCESS_KEY_ID,
				secretAccessKey: c.env.R2_SECRET_ACCESS_KEY,
				bucket: c.env.R2_BUCKET_NAME,
			});
			mediaModule ??= createMediaModule({
				presigner: presignerConfig
					? createR2UploadPresigner(presignerConfig)
					: null,
			});
			return mediaModule;
		},
		get notifications() {
			notificationsModule ??= createNotificationsModule({
				db: getDb(),
				vapid: getVapidConfig(c.env),
				queue: c.env.PUSH_NOTIFICATIONS_QUEUE
					? {
							send: async (message) => {
								await c.env.PUSH_NOTIFICATIONS_QUEUE.send(message);
							},
							sendBatch: async (messages) => {
								await c.env.PUSH_NOTIFICATIONS_QUEUE.sendBatch(messages);
							},
						}
					: null,
			});
			return notificationsModule;
		},
		get realtime() {
			realtimeModule ??= createRealtimeModule({
				namespace: c.env.REALTIME,
				waitUntil: (promise) => {
					try {
						c.executionCtx.waitUntil(promise);
					} catch {
						void promise;
					}
				},
			});
			return realtimeModule;
		},
	};

	c.set("services", services);
	await next();
});
