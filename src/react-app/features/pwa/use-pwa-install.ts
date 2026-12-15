import { useEffect } from "react";
import { create } from "zustand";

export const PWA_INSTALL_BANNER_SEEN_KEY = "rio-clorinda:pwa-install:v1";

export interface BeforeInstallPromptEventLike extends Event {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type PWAInstallOutcome = "accepted" | "dismissed" | "unavailable";
export type PWAInstallAvailability = "installed" | "prompt" | "ios" | "unavailable";

interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export function hasSeenPWAInstallBanner(storage?: StorageLike): boolean {
	try {
		const target =
			storage ??
			(typeof window !== "undefined" ? window.localStorage : undefined);
		return target?.getItem(PWA_INSTALL_BANNER_SEEN_KEY) != null;
	} catch {
		return false;
	}
}

export function markPWAInstallBannerSeen(storage?: StorageLike): void {
	try {
		const target =
			storage ??
			(typeof window !== "undefined" ? window.localStorage : undefined);
		target?.setItem(PWA_INSTALL_BANNER_SEEN_KEY, "seen");
	} catch {
		// Storage can be unavailable (private mode, quotas); the banner is best-effort.
	}
}

export function isIOSPlatform(
	userAgent: string,
	platform: string,
	maxTouchPoints: number,
): boolean {
	if (/iphone|ipad|ipod/i.test(userAgent)) {
		return true;
	}
	return platform === "MacIntel" && maxTouchPoints > 1;
}

export function resolvePWAInstallAvailability(input: {
	installed: boolean;
	canPrompt: boolean;
	isIOS: boolean;
}): PWAInstallAvailability {
	if (input.installed) {
		return "installed";
	}
	if (input.canPrompt) {
		return "prompt";
	}
	if (input.isIOS) {
		return "ios";
	}
	return "unavailable";
}

interface IOSNavigator extends Navigator {
	standalone?: boolean;
}

function readStandaloneDisplay(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(display-mode: standalone)").matches
	);
}

function readIOSStandalone(): boolean {
	if (typeof navigator === "undefined") {
		return false;
	}
	return (navigator as IOSNavigator).standalone === true;
}

function readIsIOS(): boolean {
	if (typeof navigator === "undefined") {
		return false;
	}
	return isIOSPlatform(
		navigator.userAgent ?? "",
		navigator.platform ?? "",
		navigator.maxTouchPoints ?? 0,
	);
}

interface PWAInstallStore {
	deferredPrompt: BeforeInstallPromptEventLike | null;
	installed: boolean;
	isIOS: boolean;
	bannerSeen: boolean;
	promptInstall: () => Promise<PWAInstallOutcome>;
	dismissBanner: () => void;
	handleBeforeInstallPrompt: (event: BeforeInstallPromptEventLike) => void;
	handleAppInstalled: () => void;
}

export const usePWAInstallStore = create<PWAInstallStore>((set, get) => ({
	deferredPrompt: null,
	installed: readStandaloneDisplay() || readIOSStandalone(),
	isIOS: readIsIOS(),
	bannerSeen: hasSeenPWAInstallBanner(),
	promptInstall: async () => {
		const event = get().deferredPrompt;
		if (!event) {
			return "unavailable";
		}
		await event.prompt();
		const choice = await event.userChoice;
		set({ deferredPrompt: null });
		markPWAInstallBannerSeen();
		set({ bannerSeen: true });
		return choice.outcome;
	},
	dismissBanner: () => {
		markPWAInstallBannerSeen();
		set({ bannerSeen: true });
	},
	handleBeforeInstallPrompt: (event) => {
		set({ deferredPrompt: event });
	},
	handleAppInstalled: () => {
		markPWAInstallBannerSeen();
		set({ deferredPrompt: null, installed: true, bannerSeen: true });
	},
}));

let listenersInitialized = false;

export function initPWAInstallListeners(): void {
	if (listenersInitialized || typeof window === "undefined") {
		return;
	}
	listenersInitialized = true;

	const onBeforeInstallPrompt = (event: Event) => {
		event.preventDefault();
		usePWAInstallStore
			.getState()
			.handleBeforeInstallPrompt(event as BeforeInstallPromptEventLike);
	};
	window.addEventListener(
		"beforeinstallprompt",
		onBeforeInstallPrompt as EventListener,
	);
	window.addEventListener("appinstalled", () => {
		usePWAInstallStore.getState().handleAppInstalled();
	});
}

export function usePWAInstall() {
	useEffect(() => {
		initPWAInstallListeners();
	}, []);

	const deferredPrompt = usePWAInstallStore((state) => state.deferredPrompt);
	const installed = usePWAInstallStore((state) => state.installed);
	const isIOS = usePWAInstallStore((state) => state.isIOS);
	const bannerSeen = usePWAInstallStore((state) => state.bannerSeen);
	const promptInstall = usePWAInstallStore((state) => state.promptInstall);
	const dismissBanner = usePWAInstallStore((state) => state.dismissBanner);

	const availability = resolvePWAInstallAvailability({
		installed,
		canPrompt: deferredPrompt !== null,
		isIOS,
	});
	const showBanner =
		!bannerSeen && (availability === "prompt" || availability === "ios");

	return { availability, showBanner, promptInstall, dismissBanner };
}
