import type { SystemModule } from "../../modules/system/system.module";

export interface AppServices {
	readonly system: SystemModule;
}

export type AppEnv = {
	Bindings: Env;
	Variables: {
		requestId: string;
		services: AppServices;
	};
};
