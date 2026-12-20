import {
	HYDROMETRY_PUSH_TAG,
	hydrometryNotificationPayloadSchema,
	NOTIFICATION_HERO_STATION_ID,
} from "../../../shared/notifications";

export interface ParsedPushNotification {
	title: string;
	body: string;
	tag: string;
	url: string;
	stationId: string;
	observedAt: string | null;
}

export interface MinimalExtendableEvent {
	waitUntil(promise: Promise<unknown>): void;
}

export interface MinimalPushEvent extends MinimalExtendableEvent {
	data?: { text(): string } | null;
}

export interface MinimalNotificationLike {
	data?: {
		url?: unknown;
		stationId?: unknown;
		observedAt?: unknown;
	} | null;
	close(): void;
}

export interface MinimalNotificationClickEvent extends MinimalExtendableEvent {
	notification: MinimalNotificationLike;
}

export interface MinimalWindowClient {
	url: string;
	focus(): Promise<unknown>;
	postMessage(message: unknown): void;
}

export interface MinimalClientsLike {
	matchAll(options?: {
		type?: string;
		includeUncontrolled?: boolean;
	}): Promise<MinimalWindowClient[]>;
	openWindow(url: string): Promise<unknown>;
}

export interface MinimalRegistrationLike {
	showNotification(
		title: string,
		options?: NotificationOptions & { renotify?: boolean },
	): Promise<void>;
}

const FALLBACK_NOTIFICATION: ParsedPushNotification = {
	title: "Clorinda en Alerta",
	body: "Hay una nueva medición del río disponible.",
	tag: HYDROMETRY_PUSH_TAG,
	url: `/?station=${encodeURIComponent(NOTIFICATION_HERO_STATION_ID)}`,
	stationId: NOTIFICATION_HERO_STATION_ID,
	observedAt: null,
};

export function parsePushEventPayload(
	rawText: string | null,
): ParsedPushNotification {
	if (!rawText) {
		return FALLBACK_NOTIFICATION;
	}
	try {
		const parsed = hydrometryNotificationPayloadSchema.safeParse(
			JSON.parse(rawText),
		);
		if (!parsed.success) {
			return FALLBACK_NOTIFICATION;
		}
		return {
			title: parsed.data.title,
			body: parsed.data.body,
			tag: parsed.data.tag,
			url: parsed.data.url,
			stationId: parsed.data.stationId,
			observedAt: parsed.data.observedAt,
		};
	} catch {
		return FALLBACK_NOTIFICATION;
	}
}

export async function showPushNotification(
	event: MinimalPushEvent,
	registration: MinimalRegistrationLike,
): Promise<void> {
	let rawText: string | null;
	try {
		rawText = event.data ? event.data.text() : null;
	} catch {
		rawText = null;
	}
	const notification = parsePushEventPayload(rawText);
	await registration.showNotification(notification.title, {
		body: notification.body,
		icon: "/icons/icon-192.png",
		badge: "/icons/icon-192.png",
		tag: notification.tag,
		renotify: true,
		data: {
			url: notification.url,
			stationId: notification.stationId,
			observedAt: notification.observedAt,
		},
	});
}

export function handlePushEvent(
	event: MinimalPushEvent,
	registration: MinimalRegistrationLike,
): void {
	event.waitUntil(showPushNotification(event, registration));
}

function resolveSafeTargetUrl(rawUrl: unknown, origin: string): string {
	if (typeof rawUrl === "string" && rawUrl.startsWith("/")) {
		return new URL(rawUrl, origin).href;
	}
	return new URL(
		`/?station=${encodeURIComponent(NOTIFICATION_HERO_STATION_ID)}`,
		origin,
	).href;
}

export async function focusOrOpenNotificationTarget(
	notification: MinimalNotificationLike,
	clients: MinimalClientsLike,
	origin: string,
): Promise<void> {
	notification.close();
	const stationId =
		typeof notification.data?.stationId === "string" &&
		notification.data.stationId.length > 0
			? notification.data.stationId
			: NOTIFICATION_HERO_STATION_ID;
	const targetUrl = resolveSafeTargetUrl(notification.data?.url, origin);

	const windowClients = await clients.matchAll({
		type: "window",
		includeUncontrolled: true,
	});
	const existingClient = windowClients.find((client) => {
		try {
			return new URL(client.url).origin === origin;
		} catch {
			return false;
		}
	});

	if (existingClient) {
		existingClient.postMessage({
			type: "OPEN_STATION",
			stationId,
		});
		await existingClient.focus();
		return;
	}

	await clients.openWindow(targetUrl);
}

export function handleNotificationClickEvent(
	event: MinimalNotificationClickEvent,
	clients: MinimalClientsLike,
	origin: string,
): void {
	event.waitUntil(
		focusOrOpenNotificationTarget(event.notification, clients, origin),
	);
}
