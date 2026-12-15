import type { HydrometryModule } from "../../modules/hydrometry/hydrometry.module";
import type { MarkersModule } from "../../modules/markers/markers.module";
import type { SystemModule } from "../../modules/system/system.module";

export interface AppServices {
	readonly system: SystemModule;
	readonly hydrometry: HydrometryModule;
	readonly markers: MarkersModule;
}

export type AppEnv = {
	Bindings: Env;
	Variables: {
		requestId: string;
		services: AppServices;
	};
};
