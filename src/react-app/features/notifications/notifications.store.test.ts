import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	loadNotificationPreferences,
	NOTIFICATIONS_PREFERENCES_KEY,
	useNotificationsStore,
} from "./notifications.store";

describe("notifications store", () => {
	beforeEach(() => {
		window.localStorage.clear();
		useNotificationsStore.getState().resetForTests();
	});

	afterEach(() => {
		window.localStorage.clear();
		useNotificationsStore.getState().resetForTests();
	});

	it("defaults to enabled on first visit with null lastSeenReading", () => {
		const prefs = loadNotificationPreferences(window.localStorage);
		expect(prefs).toEqual({
			enabled: true,
			markerFollowUpsEnabled: true,
			pushPromptDismissed: false,
			lastSeenReading: null,
			dismissedFollowUps: {},
		});
		expect(useNotificationsStore.getState().enabled).toBe(true);
		expect(useNotificationsStore.getState().markerFollowUpsEnabled).toBe(true);
	});

	it("persists enabled, dismissal, follow-up preferences, and lastSeenReading changes", () => {
		useNotificationsStore.getState().setEnabled(false);
		useNotificationsStore.getState().setMarkerFollowUpsEnabled(false);
		useNotificationsStore.getState().setPushPromptDismissed(true);
		useNotificationsStore
			.getState()
			.dismissMarkerFollowUpNotice("marker-1", "2026-12-20T16:00:00.000Z");
		useNotificationsStore.getState().setLastSeenReading({
			stationId: "ina-puerto-pilcomayo-pna",
			observedAt: "2026-12-20T15:00:00.000Z",
			floodStatus: "normal",
			dispatchedAt: "2026-12-20T15:05:00.000Z",
		});

		const raw = window.localStorage.getItem(NOTIFICATIONS_PREFERENCES_KEY);
		expect(raw).not.toBeNull();
		expect(loadNotificationPreferences(window.localStorage)).toEqual({
			enabled: false,
			markerFollowUpsEnabled: false,
			pushPromptDismissed: true,
			lastSeenReading: {
				stationId: "ina-puerto-pilcomayo-pna",
				observedAt: "2026-12-20T15:00:00.000Z",
				floodStatus: "normal",
				dispatchedAt: "2026-12-20T15:05:00.000Z",
			},
			dismissedFollowUps: {
				"marker-1": "2026-12-20T16:00:00.000Z",
			},
		});
	});

	it("recovers safely from corrupted JSON in localStorage", () => {
		window.localStorage.setItem(NOTIFICATIONS_PREFERENCES_KEY, "{not-json");
		expect(loadNotificationPreferences(window.localStorage)).toEqual({
			enabled: true,
			markerFollowUpsEnabled: true,
			pushPromptDismissed: false,
			lastSeenReading: null,
			dismissedFollowUps: {},
		});
	});
});
