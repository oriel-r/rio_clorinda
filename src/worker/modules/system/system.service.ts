import type { HealthResponse, HelloResponse } from "../../../shared/api";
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
	};
}

export type SystemService = ReturnType<typeof createSystemService>;
