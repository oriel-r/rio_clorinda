export interface HealthResponse {
	status: "ok";
	timestamp: string;
}

export interface HelloResponse {
	message: string;
}

export interface ApiErrorResponse {
	error: string;
	path?: string;
}
