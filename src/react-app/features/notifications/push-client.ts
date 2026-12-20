import {
	decodeBase64Url,
	type UpsertPushSubscriptionBody,
} from "../../../shared/notifications";
import { arrayBufferToBase64Url, type BrowserNotificationPermission } from "./notifications.store";

export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
	const decoded = decodeBase64Url(base64Url);
	if (!decoded) {
		throw new Error("Clave VAPID pública inválida.");
	}
	const buffer = new ArrayBuffer(decoded.byteLength);
	const out = new Uint8Array(buffer);
	out.set(decoded);
	return out;
}

export function isPushSupported(): boolean {
	if (typeof window === "undefined" || typeof navigator === "undefined") {
		return false;
	}
	return (
		"serviceWorker" in navigator &&
		"PushManager" in window &&
		"Notification" in window
	);
}

export function getNotificationPermission(): BrowserNotificationPermission {
	if (!isPushSupported()) {
		return "unsupported";
	}
	const permission = window.Notification.permission;
	if (permission === "granted" || permission === "denied" || permission === "default") {
		return permission;
	}
	return "default";
}

export async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
	if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
		return null;
	}
	try {
		return await navigator.serviceWorker.ready;
	} catch {
		return null;
	}
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
	if (!isPushSupported()) {
		return null;
	}
	const registration = await getReadyServiceWorkerRegistration();
	if (!registration?.pushManager) {
		return null;
	}
	try {
		return await registration.pushManager.getSubscription();
	} catch {
		return null;
	}
}

export function serializePushSubscription(
	subscription: PushSubscription,
): UpsertPushSubscriptionBody {
	const p256dh = subscription.getKey("p256dh");
	const auth = subscription.getKey("auth");
	if (!p256dh || !auth) {
		throw new Error("La suscripción push del navegador no incluye claves.");
	}
	return {
		endpoint: subscription.endpoint,
		expirationTime: subscription.expirationTime ?? null,
		keys: {
			p256dh: arrayBufferToBase64Url(p256dh),
			auth: arrayBufferToBase64Url(auth),
		},
	};
}

export async function subscribeBrowserToPush(
	vapidPublicKey: string,
): Promise<PushSubscription> {
	if (!isPushSupported()) {
		throw new Error("Este navegador no soporta notificaciones push.");
	}
	const registration = await getReadyServiceWorkerRegistration();
	if (!registration?.pushManager) {
		throw new Error("El service worker no está disponible todavía.");
	}
	const existing = await registration.pushManager.getSubscription();
	if (existing) {
		return existing;
	}
	return registration.pushManager.subscribe({
		userVisibleOnly: true,
		applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
	});
}

export async function unsubscribeBrowserFromPush(): Promise<string | null> {
	const existing = await getExistingPushSubscription();
	if (!existing) {
		return null;
	}
	const endpoint = existing.endpoint;
	await existing.unsubscribe().catch(() => false);
	return endpoint;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
	if (!isPushSupported()) {
		return "unsupported";
	}
	const result = await window.Notification.requestPermission();
	if (result === "granted" || result === "denied" || result === "default") {
		return result;
	}
	return "default";
}
