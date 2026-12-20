import { create } from "zustand";
import {
	encodeBase64Url,
	type HydrometryNotificationPayload,
	type NotificationDispatchState,
} from "../../../shared/notifications";

export const NOTIFICATIONS_PREFERENCES_KEY = "rio-clorinda:notifications:v1";

export type BrowserNotificationPermission =
	| "default"
	| "granted"
	| "denied"
	| "unsupported";

export interface PersistedNotificationPreferences {
	enabled: boolean;
	pushPromptDismissed: boolean;
	lastSeenReading: NotificationDispatchState | null;
}

interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

const DEFAULT_PREFERENCES: PersistedNotificationPreferences = {
	enabled: true,
	pushPromptDismissed: false,
	lastSeenReading: null,
};

function getSafeStorage(storage?: StorageLike): StorageLike | undefined {
	if (storage) {
		return storage;
	}
	try {
		return typeof window !== "undefined" ? window.localStorage : undefined;
	} catch {
		return undefined;
	}
}

export function loadNotificationPreferences(
	storage?: StorageLike,
): PersistedNotificationPreferences {
	const target = getSafeStorage(storage);
	if (!target) {
		return { ...DEFAULT_PREFERENCES };
	}
	try {
		const raw = target.getItem(NOTIFICATIONS_PREFERENCES_KEY);
		if (!raw) {
			return { ...DEFAULT_PREFERENCES };
		}
		const parsed = JSON.parse(raw) as Partial<PersistedNotificationPreferences>;
		const lastSeen = parsed.lastSeenReading;
		const validLastSeen =
			lastSeen &&
			typeof lastSeen.stationId === "string" &&
			typeof lastSeen.observedAt === "string" &&
			typeof lastSeen.floodStatus === "string" &&
			typeof lastSeen.dispatchedAt === "string"
				? lastSeen
				: null;
		return {
			enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
			pushPromptDismissed: parsed.pushPromptDismissed === true,
			lastSeenReading: validLastSeen,
		};
	} catch {
		return { ...DEFAULT_PREFERENCES };
	}
}

export function saveNotificationPreferences(
	preferences: PersistedNotificationPreferences,
	storage?: StorageLike,
): void {
	const target = getSafeStorage(storage);
	if (!target) {
		return;
	}
	try {
		target.setItem(
			NOTIFICATIONS_PREFERENCES_KEY,
			JSON.stringify(preferences),
		);
	} catch {
		// localStorage can be unavailable (private mode, quotas); preferences degrade gracefully.
	}
}

export interface NotificationsStoreState extends PersistedNotificationPreferences {
	pushSupported: boolean;
	permission: BrowserNotificationPermission;
	pushServerEnabled: boolean;
	vapidPublicKey: string | null;
	isSubscribed: boolean;
	isSyncingPush: boolean;
	pushError: string | null;
	inAppNotice: HydrometryNotificationPayload | null;
	setEnabled: (enabled: boolean) => void;
	setPushPromptDismissed: (dismissed: boolean) => void;
	setLastSeenReading: (reading: NotificationDispatchState | null) => void;
	setPushRuntimeState: (
		partial: Partial<
			Pick<
				NotificationsStoreState,
				| "pushSupported"
				| "permission"
				| "pushServerEnabled"
				| "vapidPublicKey"
				| "isSubscribed"
				| "isSyncingPush"
				| "pushError"
			>
		>,
	) => void;
	setInAppNotice: (notice: HydrometryNotificationPayload | null) => void;
	hydrateFromStorage: (storage?: StorageLike) => void;
	resetForTests: () => void;
}

const initialPreferences = loadNotificationPreferences();

function persistFromState(state: NotificationsStoreState): void {
	saveNotificationPreferences({
		enabled: state.enabled,
		pushPromptDismissed: state.pushPromptDismissed,
		lastSeenReading: state.lastSeenReading,
	});
}

export const useNotificationsStore = create<NotificationsStoreState>(
	(set, get) => ({
		...initialPreferences,
		pushSupported: false,
		permission: "unsupported",
		pushServerEnabled: false,
		vapidPublicKey: null,
		isSubscribed: false,
		isSyncingPush: false,
		pushError: null,
		inAppNotice: null,
		setEnabled: (enabled) => {
			set((state) => ({
				enabled,
				pushError: null,
				inAppNotice: enabled ? state.inAppNotice : null,
			}));
			persistFromState(get());
		},
		setPushPromptDismissed: (pushPromptDismissed) => {
			set({ pushPromptDismissed });
			persistFromState(get());
		},
		setLastSeenReading: (lastSeenReading) => {
			set({ lastSeenReading });
			persistFromState(get());
		},
		setPushRuntimeState: (partial) => set(partial),
		setInAppNotice: (inAppNotice) => set({ inAppNotice }),
		hydrateFromStorage: (storage) => {
			const loaded = loadNotificationPreferences(storage);
			set({
				enabled: loaded.enabled,
				pushPromptDismissed: loaded.pushPromptDismissed,
				lastSeenReading: loaded.lastSeenReading,
			});
		},
		resetForTests: () => {
			set({
				...DEFAULT_PREFERENCES,
				pushSupported: false,
				permission: "unsupported",
				pushServerEnabled: false,
				vapidPublicKey: null,
				isSubscribed: false,
				isSyncingPush: false,
				pushError: null,
				inAppNotice: null,
			});
		},
	}),
);

export function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
	return encodeBase64Url(new Uint8Array(buffer));
}
