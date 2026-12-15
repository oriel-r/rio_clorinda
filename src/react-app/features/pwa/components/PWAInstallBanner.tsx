import IconClose from "~icons/material-symbols/close-rounded";
import IconInstallMobile from "~icons/material-symbols/install-mobile-rounded";
import { Button } from "@/components/ui/button";
import { usePWAInstall } from "@/features/pwa/use-pwa-install";

export function PWAInstallBanner() {
	const { availability, showBanner, promptInstall, dismissBanner } =
		usePWAInstall();

	if (!showBanner) {
		return null;
	}

	return (
		<div
			data-testid="pwa-install-banner"
			role="region"
			aria-label="Instalar Río Clorinda como aplicación"
			className="fixed inset-x-3 bottom-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px)+0.75rem)] z-40 flex items-start gap-3 rounded-2xl border border-border bg-background/95 p-3.5 shadow-lg backdrop-blur-md sm:inset-x-auto sm:right-3 sm:bottom-3 sm:w-80"
		>
			<span className="shrink-0 rounded-xl bg-[#0f172a] p-2 text-white">
				<IconInstallMobile className="size-6" aria-hidden="true" />
			</span>
			<div className="min-w-0 flex-1">
				<p className="text-sm font-semibold">Instalá Río Clorinda</p>
				{availability === "prompt" ? (
					<>
						<p className="mt-0.5 text-xs text-muted-foreground">
							Acceso directo desde tu pantalla de inicio, sin abrir el
							navegador.
						</p>
						<div className="mt-2 flex items-center gap-2">
							<Button
								type="button"
								size="sm"
								className="min-h-11 px-4"
								onClick={() => {
									void promptInstall();
								}}
							>
								Instalar
							</Button>
							<Button
								type="button"
								size="sm"
								variant="ghost"
								className="min-h-11 px-3"
								onClick={dismissBanner}
							>
								Ahora no
							</Button>
						</div>
					</>
				) : availability === "ios" ? (
					<p className="mt-0.5 text-xs text-muted-foreground">
						Tocá{" "}
						<span className="font-medium text-foreground">Compartir</span> y
						luego{" "}
						<span className="font-medium text-foreground">
							«Agregar a pantalla de inicio»
						</span>
						.
					</p>
				) : (
					<p className="mt-0.5 text-xs text-muted-foreground">
						Abrí el menú{" "}
						<span className="font-medium text-foreground">⋮</span> de tu
						navegador y elegí{" "}
						<span className="font-medium text-foreground">
							«Instalar aplicación»
						</span>
						.
					</p>
				)}
			</div>
			<button
				type="button"
				aria-label="Descartar"
				onClick={dismissBanner}
				className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
			>
				<IconClose className="size-5" aria-hidden="true" />
			</button>
		</div>
	);
}
