import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type {
	ApiErrorResponse,
	HealthResponse,
	HelloResponse,
} from "../shared/api";

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", secureHeaders());

app.get("/api/health", (c) => {
	const payload: HealthResponse = {
		status: "ok",
		timestamp: new Date().toISOString(),
	};
	return c.json(payload);
});

app.get("/api/hello", (c) => {
	const payload: HelloResponse = {
		message: "Hola desde Hono en Cloudflare Workers",
	};
	return c.json(payload);
});

app.notFound((c) => {
	const payload: ApiErrorResponse = {
		error: "Not Found",
		path: c.req.path,
	};
	return c.json(payload, 404);
});

app.onError((err, c) => {
	console.error(
		JSON.stringify({
			message: "unhandled api error",
			path: c.req.path,
			method: c.req.method,
			error: err instanceof Error ? err.message : String(err),
		}),
	);
	const payload: ApiErrorResponse = {
		error: "Internal Server Error",
	};
	return c.json(payload, 500);
});

export default app;
