import { useCallback } from "react";
import { usePWAInstallStore } from "@/features/pwa/use-pwa-install";
import {
	deletePushSubscription,
	getNotificationsConfig,
	upsertPushSubscription,
} from "@/lib/api";
import { useNotificationsStore } from "./notifications.store";
import {
	getExistingPushSubscription,
	getNotificationPermission,
	isPushSupported,
	requestBrowserNotificationPermission,
	serializePushSubscription,
	subscribeBrowserToPush,
	unsubscribeBrowserFromPush,
} from "./push-client";

async function registerExistingOrNewSubscription(
	vapidPublicKey: string,
	markerFollowUpsEnabled: boolean,
): Promise<boolean> {
	const subscription = await subscribeBrowserToPush(vapidPublicKey);
	const serialized = serializePushSubscription(subscription);
	await upsertPushSubscription({
		...serialized,
		markerFollowUpsEnabled,
	});
	return true;
}

export async function syncNotificationsPushState(): Promise<void> {
	const store = useNotificationsStore.getState();
	const pushSupported = isPushSupported();
	const permission = getNotificationPermission();
	store.setPushRuntimeState({ pushSupported, permission });

	let serverEnabled = store.pushServerEnabled;
	let vapidPublicKey = store.vapidPublicKey;

	try {
		const config = await getNotificationsConfig();
		serverEnabled = config.enabled;
		vapidPublicKey = config.vapidPublicKey;
		store.setPushRuntimeState({
			pushServerEnabled: serverEnabled,
			vapidPublicKey,
		});
	} catch {
		// Config fetch is best-effort; in-app notifications continue unaffected.
	}

	if (!pushSupported) {
		store.setPushRuntimeState({ isSubscribed: false });
		return;
	}

	const existing = await getExistingPushSubscription();
	if (store.enabled && serverEnabled && vapidPublicKey && permission === "granted") {
		try {
			const subscription =
				existing ?? (await subscribeBrowserToPush(vapidPublicKey));
			await upsertPushSubscription({
				...serializePushSubscription(subscription),
				markerFollowUpsEnabled: store.markerFollowUpsEnabled,
			});
			store.setPushRuntimeState({ isSubscribed: true, pushError: null });
		} catch {
			store.setPushRuntimeState({ isSubscribed: existing !== null });
		}
		return;
	}

	if (!store.enabled && existing) {
		const endpoint = await unsubscribeBrowserFromPush();
		if (endpoint) {
			await deletePushSubscription(endpoint).catch(() => undefined);
		}
		store.setPushRuntimeState({ isSubscribed: false, pushError: null });
		return;
	}

	store.setPushRuntimeState({ isSubscribed: existing !== null });
}

export async function enableDevicePushNotifications(): Promise<boolean> {
	const store = useNotificationsStore.getState();
	const pwa = usePWAInstallStore.getState();
	if (pwa.isIOS && !pwa.installed) {
		return false;
	}

	const pushSupported = isPushSupported();
	if (!pushSupported) {
		store.setPushRuntimeState({ pushSupported: false, permission: "unsupported" });
		return false;
	}

	store.setPushRuntimeState({ isSyncingPush: true, pushError: null });
	try {
		let vapidPublicKey = store.vapidPublicKey;
		let serverEnabled = store.pushServerEnabled;
		if (!serverEnabled || !vapidPublicKey) {
			const config = await getNotificationsConfig();
			serverEnabled = config.enabled;
			vapidPublicKey = config.vapidPublicKey;
			store.setPushRuntimeState({
				pushServerEnabled: serverEnabled,
				vapidPublicKey,
			});
		}
		if (!serverEnabled || !vapidPublicKey) {
			store.setPushRuntimeState({
				pushError: "Las notificaciones en el dispositivo no están disponibles ahora.",
			});
			return false;
		}

		let permission = getNotificationPermission();
		if (permission === "default") {
			permission = await requestBrowserNotificationPermission();
		}
		store.setPushRuntimeState({ permission });
		if (permission !== "granted") {
			store.setPushRuntimeState({ isSubscribed: false });
			return false;
		}

		await registerExistingOrNewSubscription(
			vapidPublicKey,
			useNotificationsStore.getState().markerFollowUpsEnabled,
		);
		store.setPushPromptDismissed(true);
		store.setPushRuntimeState({ isSubscribed: true, pushError: null });
		return true;
	} catch {
		store.setPushRuntimeState({
			pushError: "No se pudieron activar las notificaciones en este dispositivo.",
		});
		return false;
	} finally {
		store.setPushRuntimeState({ isSyncingPush: false });
	}
}

export async function disableDevicePushNotifications(): Promise<void> {
	const store = useNotificationsStore.getState();
	store.setPushRuntimeState({ isSyncingPush: true, pushError: null });
	try {
		const endpoint = await unsubscribeBrowserFromPush();
		if (endpoint) {
			await deletePushSubscription(endpoint).catch(() => undefined);
		}
		store.setPushRuntimeState({ isSubscribed: false });
	} finally {
		store.setPushRuntimeState({ isSyncingPush: false });
	}
}

export function useNotificationsActions() {
	const setNotificationsEnabled = useCallback(async (nextEnabled: boolean) => {
		const store = useNotificationsStore.getState();
		store.setEnabled(nextEnabled);
		if (!nextEnabled) {
			await disableDevicePushNotifications();
			return;
		}
		const pwa = usePWAInstallStore.getState();
		if (
			isPushSupported() &&
			store.pushServerEnabled &&
			!(pwa.isIOS && !pwa.installed)
		) {
			const permission = getNotificationPermission();
			if (permission === "granted" || permission === "default") {
				await enableDevicePushNotifications();
			}
		}
	}, []);

	const setMarkerFollowUpsEnabled = useCallback(async (nextEnabled: boolean) => {
		const store = useNotificationsStore.getState();
		store.setMarkerFollowUpsEnabled(nextEnabled);
		if (!isPushSupported() || !store.isSubscribed) {
			return;
		}
		store.setPushRuntimeState({ isSyncingPush: true, pushError: null });
		try {
			const existing = await getExistingPushSubscription();
			if (existing) {
				await upsertPushSubscription({
					...serializePushSubscription(existing),
					markerFollowUpsEnabled: nextEnabled,
				});
			}
		} catch {
			store.setPushRuntimeState({
				pushError:
					"No se pudo guardar la preferencia de seguimiento en este dispositivo.",
			});
		} finally {
			store.setPushRuntimeState({ isSyncingPush: false });
		}
	}, []);

	const enableDevicePush = useCallback(async () => {
		return enableDevicePushNotifications();
	}, []);

	const dismissPushPrompt = useCallback(() => {
		useNotificationsStore.getState().setPushPromptDismissed(true);
	}, []);

	const dismissInAppNotice = useCallback(() => {
		useNotificationsStore.getState().setInAppNotice(null);
	}, []);

	return {
		setNotificationsEnabled,
		setMarkerFollowUpsEnabled,
		enableDevicePush,
		dismissPushPrompt,
		dismissInAppNotice,
	};
}
