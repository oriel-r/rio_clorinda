import type {
	HealthResponse,
	HelloResponse,
	SystemSettingResponse,
} from "../../../shared/api";
import type { SystemRepository } from "./system.repository";

export function createSystemService(repository: SystemRepository) {
	return {
		async getHealth(): Promise<HealthResponse> {
			await repository.pingDatabase();
			return {
				status: "ok",
				timestamp: repository.getCurrentTimestamp(),
			};
		},
		getHello(): HelloResponse {
			return {
				message: repository.getGreetingMessage(),
			};
		},
		async getSetting(key: string): Promise<SystemSettingResponse | null> {
			return repository.getSetting(key);
		},
		async upsertSetting(
			key: string,
			value: string,
		): Promise<SystemSettingResponse> {
			return repository.upsertSetting(key, value);
		},
	};
}

export type SystemService = ReturnType<typeof createSystemService>;
