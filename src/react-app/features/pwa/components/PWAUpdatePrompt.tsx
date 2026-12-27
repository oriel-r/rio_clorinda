import { Button } from "@/components/ui/button";
import { usePWAUpdateStore } from "@/features/pwa/pwa-update.store";

export function PWAUpdatePrompt() {
	const updateReady = usePWAUpdateStore((state) => state.updateReady);
	const applyUpdate = usePWAUpdateStore((state) => state.applyUpdate);
	const clearUpdateReady = usePWAUpdateStore(
		(state) => state.clearUpdateReady,
	);

	if (!updateReady) {
		return null;
	}

	return (
		<div
			data-testid="pwa-update-prompt"
			role="region"
			aria-label="Actualización disponible"
			className="fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] left-1/2 z-[80] flex w-[min(24rem,calc(100vw-1.5rem))] -translate-x-1/2 items-center gap-3 rounded-2xl bg-popover/95 p-3 shadow-lg backdrop-blur-md sm:left-[calc(var(--desktop-sidebar-offset,0px)+(100vw-var(--desktop-sidebar-offset,0px))/2)]"
		>
			<p className="min-w-0 flex-1 text-sm font-medium">
				Hay una nueva versión disponible
			</p>
			<Button
				type="button"
				size="sm"
				className="min-h-11 shrink-0 px-4"
				onClick={() => {
					if (applyUpdate) {
						void applyUpdate();
					} else {
						clearUpdateReady();
						window.location.reload();
					}
				}}
			>
				Recargar
			</Button>
		</div>
	);
}
