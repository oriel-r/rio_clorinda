import type { ActorModule } from "../actor";
import type { HydrometryModule } from "../../modules/hydrometry/hydrometry.module";
import type { MarkersModule } from "../../modules/markers/markers.module";
import type { MediaModule } from "../../modules/media/media.module";
import type { PumpingStationsModule } from "../../modules/pumping-stations/pumping-stations.module";
import type { EvacuationCentersModule } from "../../modules/evacuation-centers/evacuation-centers.module";
import type { NotificationsModule } from "../../modules/notifications/notifications.module";
import type { RealtimeModule } from "../../modules/realtime/realtime.module";
import type { RoadClosuresModule } from "../../modules/road-closures/road-closures.module";
import type { SentinelModule } from "../../modules/sentinel/sentinel.module";
import type { SystemModule } from "../../modules/system/system.module";
import type { WeatherModule } from "../../modules/weather/weather.module";

export interface MediaBindings {
	R2_ACCESS_KEY_ID?: string;
	R2_SECRET_ACCESS_KEY?: string;
	R2_ACCOUNT_ID?: string;
	R2_BUCKET_NAME?: string;
	MEDIA_PUBLIC_BASE_URL?: string;
}

export interface ActorBindings {
	SESSION_SECRET?: string;
	TURNSTILE_SECRET_KEY?: string;
	OPERATOR_TOKEN?: string;
}

export interface ModerationBindings {
	GOOGLE_VISION_API_KEY?: string;
}

export interface NotificationBindings {
	VAPID_PUBLIC_KEY?: string;
	VAPID_PRIVATE_KEY?: string;
	VAPID_SUBJECT?: string;
}

export interface SentinelBindings {
	CDSE_CLIENT_ID?: string;
	CDSE_CLIENT_SECRET?: string;
}

export type WorkerBindings = Env &
	MediaBindings &
	ActorBindings &
	ModerationBindings &
	NotificationBindings &
	SentinelBindings;

/** Anonymous returning-visitor identity derived from the signed cookie. Hashes only; never raw IP. */
export interface ActorContext {
	sessionHash: string;
	issuedAtMs: number;
	ipHash: string | null;
}

export interface AppServices {
	readonly actor: ActorModule;
	readonly system: SystemModule;
	readonly hydrometry: HydrometryModule;
	readonly markers: MarkersModule;
	readonly pumpingStations: PumpingStationsModule;
	readonly evacuationCenters: EvacuationCentersModule;
	readonly roadClosures: RoadClosuresModule;
	readonly media: MediaModule;
	readonly notifications: NotificationsModule;
	readonly realtime: RealtimeModule;
	readonly sentinel: SentinelModule;
	readonly weather: WeatherModule;
}

export type AppEnv = {
	Bindings: WorkerBindings;
	Variables: {
		requestId: string;
		actor: ActorContext;
		services: AppServices;
	};
};
