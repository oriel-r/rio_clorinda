import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	type BeforeInstallPromptEventLike,
	hasSeenPWAInstallBanner,
	isIOSPlatform,
	markPWAInstallBannerSeen,
	PWA_INSTALL_BANNER_SEEN_KEY,
	resolvePWAInstallAvailability,
	usePWAInstallStore,
} from "@/features/pwa/use-pwa-install";

function createFakePromptEvent(outcome: "accepted" | "dismissed" = "accepted") {
	const prompt = vi.fn(async () => undefined);
	const event = new Event(
		"beforeinstallprompt",
	) as BeforeInstallPromptEventLike;
	Object.assign(event, {
		prompt,
		userChoice: Promise.resolve({ outcome, platform: "web" }),
	});
	return { event, prompt };
}

function resetStore() {
	usePWAInstallStore.setState({
		deferredPrompt: null,
		installed: false,
		isIOS: false,
		bannerSeen: false,
	});
}

beforeEach(() => {
	window.localStorage.clear();
	resetStore();
});

describe("resolvePWAInstallAvailability", () => {
	it.each([
		[{ installed: true, canPrompt: true, isIOS: true }, "installed"],
		[{ installed: false, canPrompt: true, isIOS: true }, "prompt"],
		[{ installed: false, canPrompt: false, isIOS: true }, "ios"],
		[{ installed: false, canPrompt: false, isIOS: false }, "unavailable"],
	] as const)("resolves %o to %s", (input, expected) => {
		expect(resolvePWAInstallAvailability(input)).toBe(expected);
	});
});

describe("isIOSPlatform", () => {
	it("detects iPhone and iPad user agents", () => {
		expect(
			isIOSPlatform(
				"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
				"iPhone",
				5,
			),
		).toBe(true);
		expect(
			isIOSPlatform("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", "iPad", 5),
		).toBe(true);
	});

	it("detects iPads reporting as macOS with touch support", () => {
		expect(isIOSPlatform("Mozilla/5.0 (Macintosh)", "MacIntel", 5)).toBe(true);
		expect(isIOSPlatform("Mozilla/5.0 (Macintosh)", "MacIntel", 0)).toBe(false);
	});

	it("rejects desktop browsers", () => {
		expect(
			isIOSPlatform("Mozilla/5.0 (X11; Linux x86_64)", "Linux x86_64", 0),
		).toBe(false);
	});
});

describe("banner seen persistence", () => {
	it("round-trips the seen flag through storage", () => {
		expect(hasSeenPWAInstallBanner()).toBe(false);
		markPWAInstallBannerSeen();
		expect(window.localStorage.getItem(PWA_INSTALL_BANNER_SEEN_KEY)).toBe(
			"seen",
		);
		expect(hasSeenPWAInstallBanner()).toBe(true);
	});

	it("dismissBanner marks the banner as seen", () => {
		usePWAInstallStore.getState().dismissBanner();
		expect(usePWAInstallStore.getState().bannerSeen).toBe(true);
		expect(hasSeenPWAInstallBanner()).toBe(true);
	});
});

describe("promptInstall", () => {
	it("prompts, returns the outcome, clears the deferred prompt and marks seen", async () => {
		const { event, prompt } = createFakePromptEvent("accepted");
		usePWAInstallStore.getState().handleBeforeInstallPrompt(event);

		await expect(
			usePWAInstallStore.getState().promptInstall(),
		).resolves.toBe("accepted");

		expect(prompt).toHaveBeenCalledOnce();
		expect(usePWAInstallStore.getState().deferredPrompt).toBeNull();
		expect(usePWAInstallStore.getState().bannerSeen).toBe(true);
	});

	it("returns dismissed when the browser dialog is dismissed", async () => {
		const { event } = createFakePromptEvent("dismissed");
		usePWAInstallStore.getState().handleBeforeInstallPrompt(event);

		await expect(
			usePWAInstallStore.getState().promptInstall(),
		).resolves.toBe("dismissed");
	});

	it("returns unavailable when there is no deferred prompt", async () => {
		await expect(
			usePWAInstallStore.getState().promptInstall(),
		).resolves.toBe("unavailable");
		expect(usePWAInstallStore.getState().bannerSeen).toBe(false);
	});
});

describe("handleAppInstalled", () => {
	it("marks the app as installed and hides the banner thereafter", () => {
		const { event } = createFakePromptEvent();
		usePWAInstallStore.getState().handleBeforeInstallPrompt(event);

		usePWAInstallStore.getState().handleAppInstalled();

		const state = usePWAInstallStore.getState();
		expect(state.installed).toBe(true);
		expect(state.deferredPrompt).toBeNull();
		expect(state.bannerSeen).toBe(true);
	});
});
