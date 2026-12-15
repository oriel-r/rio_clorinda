import IconInstallMobile from "~icons/material-symbols/install-mobile-rounded";
import { usePWAInstall } from "@/features/pwa/use-pwa-install";

const ROW_CLASS =
	"flex min-h-11 w-full touch-manipulation items-center gap-3 rounded-xl border border-border bg-card/80 p-3 text-left";

export function PWAInstallSettingsPanel() {
	const { availability, promptInstall } = usePWAInstall();

	if (availability === "installed") {
		return null;
	}

	const icon = (
		<span className="shrink-0 text-muted-foreground">
			<IconInstallMobile className="size-6" aria-hidden="true" />
		</span>
	);

	if (availability === "prompt") {
		return (
			<button
				type="button"
				data-testid="pwa-install-settings"
				className={`${ROW_CLASS} transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-muted/80`}
				onClick={() => {
					void promptInstall();
				}}
			>
				{icon}
				<span className="min-w-0 flex-1">
					<span className="block text-sm font-semibold">Instalar app</span>
					<span className="block text-xs text-muted-foreground">
						Agregá Río Clorinda a tu pantalla de inicio
					</span>
				</span>
			</button>
		);
	}

	return (
		<div
			data-testid="pwa-install-settings"
			className={`${ROW_CLASS} cursor-default`}
		>
			{icon}
			<span className="min-w-0 flex-1">
				<span className="block text-sm font-semibold">Instalar app</span>
				<span className="block text-xs text-muted-foreground">
					{availability === "ios"
						? "Tocá Compartir y luego «Agregar a pantalla de inicio»"
						: "Abrí el menú ⋮ de tu navegador y elegí «Instalar aplicación» o «Agregar a pantalla de inicio»"}
				</span>
			</span>
		</div>
	);
}
