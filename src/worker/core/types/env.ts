import type { HydrometryModule } from "../../modules/hydrometry/hydrometry.module";
import type { MarkersModule } from "../../modules/markers/markers.module";
import type { MediaModule } from "../../modules/media/media.module";
import type { PumpingStationsModule } from "../../modules/pumping-stations/pumping-stations.module";
import type { SystemModule } from "../../modules/system/system.module";

export interface MediaBindings {
	R2_ACCESS_KEY_ID?: string;
	R2_SECRET_ACCESS_KEY?: string;
	R2_ACCOUNT_ID?: string;
	R2_BUCKET_NAME?: string;
	MEDIA_PUBLIC_BASE_URL?: string;
}

export type WorkerBindings = Env & MediaBindings;

export interface AppServices {
	readonly system: SystemModule;
	readonly hydrometry: HydrometryModule;
	readonly markers: MarkersModule;
	readonly pumpingStations: PumpingStationsModule;
	readonly media: MediaModule;
}

export type AppEnv = {
	Bindings: WorkerBindings;
	Variables: {
		requestId: string;
		services: AppServices;
	};
};
