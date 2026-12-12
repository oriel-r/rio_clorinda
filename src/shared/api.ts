/** Response returned by `GET /api/health`. */
export interface HealthResponse {
	status: "ok";
	timestamp: string;
}

/** Response returned by `GET /api/hello`. */
export interface HelloResponse {
	message: string;
}

/** Standard error payload returned by API error handlers. */
export interface ApiErrorResponse {
	error: string;
	path?: string;
}
