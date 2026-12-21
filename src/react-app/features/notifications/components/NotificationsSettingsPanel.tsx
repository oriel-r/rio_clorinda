import IconNotifications from "~icons/material-symbols/notifications-rounded";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { usePWAInstallStore } from "@/features/pwa/use-pwa-install";
import { useNotificationsStore } from "../notifications.store";
import { useNotificationsActions } from "../use-notifications";

export function NotificationsSettingsPanel() {
	const enabled = useNotificationsStore((state) => state.enabled);
	const markerFollowUpsEnabled = useNotificationsStore(
		(state) => state.markerFollowUpsEnabled,
	);
	const pushSupported = useNotificationsStore((state) => state.pushSupported);
	const pushServerEnabled = useNotificationsStore(
		(state) => state.pushServerEnabled,
	);
	const permission = useNotificationsStore((state) => state.permission);
	const isSubscribed = useNotificationsStore((state) => state.isSubscribed);
	const isSyncingPush = useNotificationsStore((state) => state.isSyncingPush);
	const pushError = useNotificationsStore((state) => state.pushError);

	const isIOS = usePWAInstallStore((state) => state.isIOS);
	const installed = usePWAInstallStore((state) => state.installed);

	const {
		setNotificationsEnabled,
		setMarkerFollowUpsEnabled,
		enableDevicePush,
	} = useNotificationsActions();

	const iosNeedsInstall = isIOS && !installed;
	const showEnableDeviceButton =
		enabled &&
		pushSupported &&
		pushServerEnabled &&
		permission === "default" &&
		!isSubscribed &&
		!iosNeedsInstall;

	let subtitle = "Desactivadas en la app y en este dispositivo";
	if (enabled) {
		if (isSubscribed) {
			subtitle = "Activas en la app y en este dispositivo";
		} else if (iosNeedsInstall) {
			subtitle =
				"Activas en la app. En iOS, instalala en tu pantalla de inicio para recibir alertas con la app cerrada.";
		} else if (permission === "denied") {
			subtitle =
				"Activas en la app. El permiso del navegador está bloqueado para alertas con la app cerrada.";
		} else if (pushSupported && pushServerEnabled) {
			subtitle =
				"Activas en la app. Podés activar también las alertas con la app cerrada.";
		} else {
			subtitle = "Activas dentro de la app (Puerto Pilcomayo)";
		}
	}

	return (
		<div
			data-testid="notifications-settings-panel"
			className="space-y-2.5 rounded-xl bg-surface-tint p-3 text-surface-tint-foreground"
		>
			<div className="flex min-h-11 items-center gap-3">
				<span className="shrink-0 text-muted-foreground">
					<IconNotifications className="size-6" aria-hidden="true" />
				</span>
				<label
					htmlFor="notifications-master-switch"
					className="min-w-0 flex-1 cursor-pointer"
				>
					<span className="block text-sm font-semibold">
						Notificaciones del río
					</span>
					<span className="block text-xs text-muted-foreground">
						{subtitle}
					</span>
				</label>
				<Switch
					id="notifications-master-switch"
					checked={enabled}
					disabled={isSyncingPush}
					onCheckedChange={(checked) => {
						void setNotificationsEnabled(checked);
					}}
				/>
			</div>
			{enabled && (
				<div className="flex min-h-11 items-center gap-3 border-t border-border/60 pt-2.5">
					<label
						htmlFor="marker-follow-ups-switch"
						className="min-w-0 flex-1 cursor-pointer pl-9"
					>
						<span className="block text-sm font-medium">
							Seguimiento de mis puntos
						</span>
						<span className="block text-xs text-muted-foreground">
							Te consultamos de forma espaciada si tus puntos se solucionaron o
							siguen activos
						</span>
					</label>
					<Switch
						id="marker-follow-ups-switch"
						checked={markerFollowUpsEnabled}
						disabled={isSyncingPush}
						onCheckedChange={(checked) => {
							void setMarkerFollowUpsEnabled(checked);
						}}
					/>
				</div>
			)}
			{showEnableDeviceButton && (
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={isSyncingPush}
					className="min-h-11 w-full touch-manipulation"
					onClick={() => {
						void enableDevicePush();
					}}
				>
					Activar con la app cerrada
				</Button>
			)}
			{pushError && (
				<p role="alert" className="text-xs text-destructive">
					{pushError}
				</p>
			)}
		</div>
	);
}
