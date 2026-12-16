import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	PWA_UPDATE_CHECK_INTERVAL_MS,
	startPWAUpdateChecker,
} from "@/features/pwa/pwa-update-checker";

function setVisibilityState(state: DocumentVisibilityState) {
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		get: () => state,
	});
}

function setOnLine(value: boolean) {
	Object.defineProperty(window.navigator, "onLine", {
		configurable: true,
		get: () => value,
	});
}

function createRegistration() {
	return { update: vi.fn(async () => undefined) };
}

let stop: (() => void) | undefined;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
	setVisibilityState("visible");
	setOnLine(true);
});

afterEach(() => {
	stop?.();
	stop = undefined;
	vi.useRealTimers();
	setVisibilityState("visible");
	setOnLine(true);
});

describe("startPWAUpdateChecker", () => {
	it("checks for an update when the document becomes visible again", () => {
		const registration = createRegistration();
		stop = startPWAUpdateChecker(registration);

		setVisibilityState("hidden");
		document.dispatchEvent(new Event("visibilitychange"));
		expect(registration.update).not.toHaveBeenCalled();

		setVisibilityState("visible");
		document.dispatchEvent(new Event("visibilitychange"));
		expect(registration.update).toHaveBeenCalledOnce();
	});

	it("checks for an update when the window regains focus", () => {
		const registration = createRegistration();
		stop = startPWAUpdateChecker(registration);

		window.dispatchEvent(new Event("focus"));

		expect(registration.update).toHaveBeenCalledOnce();
	});

	it("checks periodically while visible", () => {
		const registration = createRegistration();
		stop = startPWAUpdateChecker(registration);

		vi.advanceTimersByTime(PWA_UPDATE_CHECK_INTERVAL_MS);
		expect(registration.update).toHaveBeenCalledOnce();

		vi.advanceTimersByTime(PWA_UPDATE_CHECK_INTERVAL_MS);
		expect(registration.update).toHaveBeenCalledTimes(2);
	});

	it("does not check more than once per interval", () => {
		const registration = createRegistration();
		stop = startPWAUpdateChecker(registration);

		window.dispatchEvent(new Event("focus"));
		document.dispatchEvent(new Event("visibilitychange"));
		window.dispatchEvent(new Event("pageshow"));
		window.dispatchEvent(new Event("online"));

		expect(registration.update).toHaveBeenCalledOnce();
	});

	it("does not check while hidden or offline", () => {
		const registration = createRegistration();
		stop = startPWAUpdateChecker(registration);

		setVisibilityState("hidden");
		vi.advanceTimersByTime(PWA_UPDATE_CHECK_INTERVAL_MS);
		expect(registration.update).not.toHaveBeenCalled();

		setVisibilityState("visible");
		setOnLine(false);
		window.dispatchEvent(new Event("focus"));
		expect(registration.update).not.toHaveBeenCalled();

		setOnLine(true);
		window.dispatchEvent(new Event("online"));
		expect(registration.update).toHaveBeenCalledOnce();
	});

	it("does not check while Data Saver is enabled", () => {
		Object.defineProperty(window.navigator, "connection", {
			configurable: true,
			get: () => ({ saveData: true }),
		});
		const registration = createRegistration();
		stop = startPWAUpdateChecker(registration);

		window.dispatchEvent(new Event("focus"));
		expect(registration.update).not.toHaveBeenCalled();

		Object.defineProperty(window.navigator, "connection", {
			configurable: true,
			get: () => undefined,
		});
		window.dispatchEvent(new Event("focus"));
		expect(registration.update).toHaveBeenCalledOnce();
	});

	it("ignores update failures", async () => {
		const registration = createRegistration();
		registration.update.mockRejectedValueOnce(new Error("offline"));
		stop = startPWAUpdateChecker(registration);

		window.dispatchEvent(new Event("focus"));
		await vi.advanceTimersByTimeAsync(0);

		expect(registration.update).toHaveBeenCalledOnce();
	});

	it("stops checking after cleanup", () => {
		const registration = createRegistration();
		stop = startPWAUpdateChecker(registration);
		stop();
		stop = undefined;

		window.dispatchEvent(new Event("focus"));
		vi.advanceTimersByTime(PWA_UPDATE_CHECK_INTERVAL_MS);

		expect(registration.update).not.toHaveBeenCalled();
	});
});
