import {
	HYDROMETRY_PUSH_TAG,
	NOTIFICATION_HERO_STATION_ID,
	pushNotificationPayloadSchema,
} from "../../../shared/notifications";

export type ParsedPushNotification =
	| {
			type: "hydrometry-reading";
			title: string;
			body: string;
			tag: string;
			url: string;
			stationId: string;
			observedAt: string | null;
	  }
	| {
			type: "marker-follow-up";
			title: string;
			body: string;
			tag: string;
			url: string;
			markerId: string;
	  };

export interface MinimalExtendableEvent {
	waitUntil(promise: Promise<unknown>): void;
}

export interface MinimalPushEvent extends MinimalExtendableEvent {
	data?: { text(): string } | null;
}

export interface MinimalNotificationLike {
	data?: {
		type?: unknown;
		url?: unknown;
		stationId?: unknown;
		observedAt?: unknown;
		markerId?: unknown;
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
	type: "hydrometry-reading",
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
		const parsed = pushNotificationPayloadSchema.safeParse(JSON.parse(rawText));
		if (!parsed.success) {
			return FALLBACK_NOTIFICATION;
		}
		if (parsed.data.type === "marker-follow-up") {
			return {
				type: "marker-follow-up",
				title: parsed.data.title,
				body: parsed.data.body,
				tag: parsed.data.tag,
				url: parsed.data.url,
				markerId: parsed.data.markerId,
			};
		}
		return {
			type: "hydrometry-reading",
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
	const data =
		notification.type === "marker-follow-up"
			? {
					type: "marker-follow-up",
					url: notification.url,
					markerId: notification.markerId,
				}
			: {
					url: notification.url,
					stationId: notification.stationId,
					observedAt: notification.observedAt,
				};
	await registration.showNotification(notification.title, {
		body: notification.body,
		icon: "/icons/icon-192.png",
		badge: "/icons/icon-192.png",
		tag: notification.tag,
		renotify: true,
		data,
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
	const markerId =
		typeof notification.data?.markerId === "string" &&
		notification.data.markerId.length > 0
			? notification.data.markerId
			: null;
	const isMarkerFollowUp =
		notification.data?.type === "marker-follow-up" || markerId !== null;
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
		if (isMarkerFollowUp && markerId) {
			existingClient.postMessage({
				type: "OPEN_MARKER_FOLLOW_UP",
				markerId,
			});
		} else {
			existingClient.postMessage({
				type: "OPEN_STATION",
				stationId,
			});
		}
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
