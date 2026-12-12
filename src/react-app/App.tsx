import { useEffect, useState } from "react";
import type { HealthResponse, HelloResponse } from "../shared/api";
import { getHealth, getHello } from "./lib/api";
import "./App.css";

interface ApiState {
	status: "loading" | "ready" | "error";
	health: HealthResponse | null;
	hello: HelloResponse | null;
	error: string | null;
}

export function App() {
	const [refreshCount, setRefreshCount] = useState(0);
	const [state, setState] = useState<ApiState>({
		status: "loading",
		health: null,
		hello: null,
		error: null,
	});

	useEffect(() => {
		const controller = new AbortController();

		Promise.all([getHealth(controller.signal), getHello(controller.signal)])
			.then(([health, hello]) => {
				if (controller.signal.aborted) return;
				setState({
					status: "ready",
					health,
					hello,
					error: null,
				});
			})
			.catch((err: unknown) => {
				if (controller.signal.aborted) return;
				setState({
					status: "error",
					health: null,
					hello: null,
					error:
						err instanceof Error ? err.message : "Error al consultar la API",
				});
			});

		return () => controller.abort();
	}, [refreshCount]);

	function handleRefresh() {
		setState((prev) => ({ ...prev, status: "loading", error: null }));
		setRefreshCount((count) => count + 1);
	}

	return (
		<main className="card">
			<header className="header">
				<div>
					<h1 className="title">Río Clorinda</h1>
					<p className="subtitle">Vite + React SPA &middot; Hono API &middot; Cloudflare Workers</p>
				</div>
				<span
					className={`badge ${
						state.status === "ready"
							? "badge-ok"
							: state.status === "error"
								? "badge-error"
								: "badge-loading"
					}`}
					aria-live="polite"
				>
					{state.status === "ready"
						? "API operativa"
						: state.status === "error"
							? "Error de API"
							: "Conectando..."}
				</span>
			</header>

			<section className="panel" aria-label="Estado del servicio">
				<p className="panel-label">Respuesta de Hono (/api/hello)</p>
				{state.status === "error" ? (
					<p className="panel-value">{state.error}</p>
				) : (
					<p className="panel-value">
						{state.hello?.message ?? "Consultando Worker..."}
					</p>
				)}
				{state.health && (
					<p className="meta">
						Health: {state.health.status} &middot; {state.health.timestamp}
					</p>
				)}
			</section>

			<div className="actions">
				<button
					type="button"
					className="button"
					onClick={handleRefresh}
					disabled={state.status === "loading"}
				>
					{state.status === "loading" ? "Consultando..." : "Probar API"}
				</button>
			</div>
		</main>
	);
}

export default App;
