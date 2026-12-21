import IconClose from "~icons/material-symbols/close-rounded";
import IconNotificationsActive from "~icons/material-symbols/notifications-active-rounded";
import { Button } from "@/components/ui/button";
import {
	resolvePWAInstallAvailability,
	usePWAInstallStore,
} from "@/features/pwa/use-pwa-install";
import { useNotificationsStore } from "../notifications.store";
import { useNotificationsActions } from "../use-notifications";

export function PushPermissionBanner() {
	const enabled = useNotificationsStore((state) => state.enabled);
	const pushPromptDismissed = useNotificationsStore(
		(state) => state.pushPromptDismissed,
	);
	const pushSupported = useNotificationsStore((state) => state.pushSupported);
	const pushServerEnabled = useNotificationsStore(
		(state) => state.pushServerEnabled,
	);
	const permission = useNotificationsStore((state) => state.permission);
	const isSubscribed = useNotificationsStore((state) => state.isSubscribed);
	const isSyncingPush = useNotificationsStore((state) => state.isSyncingPush);

	const installed = usePWAInstallStore((state) => state.installed);
	const isIOS = usePWAInstallStore((state) => state.isIOS);
	const deferredPrompt = usePWAInstallStore((state) => state.deferredPrompt);
	const bannerSeen = usePWAInstallStore((state) => state.bannerSeen);

	const { enableDevicePush, dismissPushPrompt } = useNotificationsActions();

	const pwaAvailability = resolvePWAInstallAvailability({
		installed,
		canPrompt: deferredPrompt !== null,
		isIOS,
	});
	const pwaBannerVisible =
		!bannerSeen && (pwaAvailability === "prompt" || pwaAvailability === "ios");
	const blockedOnUninstalledIOS = isIOS && !installed;

	const shouldShow =
		enabled &&
		!pushPromptDismissed &&
		pushSupported &&
		pushServerEnabled &&
		permission === "default" &&
		!isSubscribed &&
		!pwaBannerVisible &&
		!blockedOnUninstalledIOS;

	if (!shouldShow) {
		return null;
	}

	return (
		<div
			data-testid="push-permission-banner"
			role="region"
			aria-label="Activar notificaciones del río en este dispositivo"
			className="fixed inset-x-3 bottom-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px)+0.75rem)] z-40 flex items-start gap-3 rounded-2xl border border-border bg-popover/95 p-3.5 shadow-lg backdrop-blur-md sm:inset-x-auto sm:right-3 sm:bottom-3 sm:w-80"
		>
			<span className="shrink-0 rounded-xl bg-primary/15 p-2 text-primary">
				<IconNotificationsActive className="size-6" aria-hidden="true" />
			</span>
			<div className="min-w-0 flex-1">
				<p className="text-sm font-semibold text-foreground">
					Recibí alertas del río
				</p>
				<p className="mt-0.5 text-xs text-muted-foreground">
					Te avisamos cada nueva medición de Puerto Pilcomayo y te consultamos
					por los puntos que reportaste aunque tengas la app cerrada.
				</p>
				<div className="mt-2 flex items-center gap-2">
					<Button
						type="button"
						size="sm"
						disabled={isSyncingPush}
						className="min-h-11 px-4"
						onClick={() => {
							void enableDevicePush();
						}}
					>
						Activar
					</Button>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						className="min-h-11 px-3"
						onClick={dismissPushPrompt}
					>
						Ahora no
					</Button>
				</div>
			</div>
			<button
				type="button"
				aria-label="Descartar aviso de notificaciones"
				onClick={dismissPushPrompt}
				className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
			>
				<IconClose className="size-5" aria-hidden="true" />
			</button>
		</div>
	);
}
