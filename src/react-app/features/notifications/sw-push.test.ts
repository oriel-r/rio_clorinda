import { describe, expect, it, vi } from "vitest";
import {
	formatHydrometryNotification,
	HYDROMETRY_PUSH_TAG,
	NOTIFICATION_HERO_STATION_ID,
} from "../../../shared/notifications";
import {
	focusOrOpenNotificationTarget,
	parsePushEventPayload,
	showPushNotification,
} from "./sw-push";

describe("Service Worker push helpers", () => {
	it("parses valid payloads and falls back safely on missing or invalid JSON", () => {
		const valid = formatHydrometryNotification({
			stationId: NOTIFICATION_HERO_STATION_ID,
			isFallback: false,
			reading: {
				levelMeters: 4.82,
				dailyDeltaMeters: 0.12,
				deltaPeriodHours: 24,
				floodStatus: "normal",
				observedAt: "2026-12-20T15:00:00.000Z",
				timePrecision: "instant",
			},
		});

		expect(parsePushEventPayload(JSON.stringify(valid))).toEqual({
			title: valid.title,
			body: valid.body,
			tag: HYDROMETRY_PUSH_TAG,
			url: valid.url,
			stationId: NOTIFICATION_HERO_STATION_ID,
			observedAt: valid.observedAt,
		});

		expect(parsePushEventPayload(null).title).toBe("Clorinda en Alerta");
		expect(parsePushEventPayload("{broken").tag).toBe(HYDROMETRY_PUSH_TAG);
		expect(parsePushEventPayload(JSON.stringify({ nope: true })).title).toBe(
			"Clorinda en Alerta",
		);
	});

	it("displays notification with renotify and fixed tag to replace prior unread alert", async () => {
		const showNotification = vi.fn(async () => undefined);
		const payload = formatHydrometryNotification({
			stationId: NOTIFICATION_HERO_STATION_ID,
			isFallback: false,
			reading: {
				levelMeters: 5.1,
				dailyDeltaMeters: 0.25,
				deltaPeriodHours: 24,
				floodStatus: "normal",
				observedAt: "2026-12-20T16:00:00.000Z",
				timePrecision: "instant",
			},
		});

		await showPushNotification(
			{
				data: { text: () => JSON.stringify(payload) },
				waitUntil: vi.fn(),
			},
			{ showNotification },
		);

		expect(showNotification).toHaveBeenCalledWith(payload.title, {
			body: payload.body,
			icon: "/icons/icon-192.png",
			badge: "/icons/icon-192.png",
			tag: HYDROMETRY_PUSH_TAG,
			renotify: true,
			data: {
				url: payload.url,
				stationId: payload.stationId,
				observedAt: payload.observedAt,
			},
		});
	});

	it("focuses an existing same-origin client and posts OPEN_STATION", async () => {
		const postMessage = vi.fn();
		const focus = vi.fn(async () => undefined);
		const openWindow = vi.fn(async () => undefined);
		const close = vi.fn();

		await focusOrOpenNotificationTarget(
			{
				data: {
					url: "/?station=ina-puerto-pilcomayo-sat",
					stationId: "ina-puerto-pilcomayo-sat",
				},
				close,
			},
			{
				matchAll: async () => [
					{ url: "https://other.example/", focus: vi.fn(), postMessage: vi.fn() },
					{ url: "https://clorinda.example/", focus, postMessage },
				],
				openWindow,
			},
			"https://clorinda.example",
		);

		expect(close).toHaveBeenCalledTimes(1);
		expect(postMessage).toHaveBeenCalledWith({
			type: "OPEN_STATION",
			stationId: "ina-puerto-pilcomayo-sat",
		});
		expect(focus).toHaveBeenCalledTimes(1);
		expect(openWindow).not.toHaveBeenCalled();
	});

	it("opens a new window with the station deep-link when no same-origin tab exists", async () => {
		const openWindow = vi.fn(async () => undefined);
		const close = vi.fn();

		await focusOrOpenNotificationTarget(
			{
				data: {
					url: "/?station=ina-puerto-pilcomayo-pna",
					stationId: "ina-puerto-pilcomayo-pna",
				},
				close,
			},
			{
				matchAll: async () => [],
				openWindow,
			},
			"https://clorinda.example",
		);

		expect(close).toHaveBeenCalledTimes(1);
		expect(openWindow).toHaveBeenCalledWith(
			"https://clorinda.example/?station=ina-puerto-pilcomayo-pna",
		);
	});
});
