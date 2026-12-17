import { isRouteErrorResponse, useRouteError } from "react-router";
import { Button } from "@/components/ui/button";
import { isChunkLoadError } from "@/features/pwa/pwa-chunk-recovery";

export function RouteErrorFallback() {
	const error = useRouteError();
	const chunkError = isChunkLoadError(error);
	const statusDetail = isRouteErrorResponse(error)
		? `${error.status} ${error.statusText}`.trim()
		: null;

	return (
		<main
			role="alert"
			className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground"
		>
			<div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-lg">
				<h1 className="text-lg font-semibold">
					{chunkError
						? "No pudimos cargar la aplicación"
						: "Ocurrió un error inesperado"}
				</h1>
				<p className="mt-2 text-sm text-muted-foreground">
					{chunkError
						? "Parece que hay una versión nueva disponible. Recargá para continuar."
						: "Recargá la página para volver a intentarlo."}
				</p>
				{statusDetail ? (
					<p className="mt-2 text-xs text-muted-foreground">{statusDetail}</p>
				) : null}
				<Button
					type="button"
					className="mt-4 min-h-11 px-4"
					onClick={() => window.location.reload()}
				>
					Recargar
				</Button>
			</div>
		</main>
	);
}
