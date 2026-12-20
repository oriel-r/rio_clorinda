import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	type BeforeInstallPromptEventLike,
	usePWAInstallStore,
} from "@/features/pwa/use-pwa-install";
import { useNotificationsStore } from "../notifications.store";
import { PushPermissionBanner } from "./PushPermissionBanner";

const mockEnableDevicePush = vi.fn(async () => true);

vi.mock("../use-notifications", () => ({
	useNotificationsActions: () => ({
		setNotificationsEnabled: vi.fn(),
		enableDevicePush: mockEnableDevicePush,
		dismissPushPrompt: () => {
			useNotificationsStore.getState().setPushPromptDismissed(true);
		},
		dismissInAppNotice: vi.fn(),
	}),
}));

describe("PushPermissionBanner", () => {
	beforeEach(() => {
		window.localStorage.clear();
		mockEnableDevicePush.mockClear();
		useNotificationsStore.getState().resetForTests();
		useNotificationsStore.getState().setPushRuntimeState({
			pushSupported: true,
			pushServerEnabled: true,
			permission: "default",
			isSubscribed: false,
		});
		usePWAInstallStore.setState({
			deferredPrompt: null,
			installed: false,
			isIOS: false,
			bannerSeen: true,
		});
	});

	afterEach(() => {
		window.localStorage.clear();
		useNotificationsStore.getState().resetForTests();
	});

	it("stays hidden while the PWA install banner is visible", () => {
		usePWAInstallStore.setState({
			deferredPrompt: {} as BeforeInstallPromptEventLike,
			bannerSeen: false,
		});
		render(<PushPermissionBanner />);
		expect(
			screen.queryByTestId("push-permission-banner"),
		).not.toBeInTheDocument();
	});

	it("stays hidden on uninstalled iOS devices", () => {
		usePWAInstallStore.setState({ isIOS: true, installed: false });
		render(<PushPermissionBanner />);
		expect(
			screen.queryByTestId("push-permission-banner"),
		).not.toBeInTheDocument();
	});

	it("invokes enableDevicePush when Activar is clicked and hides after dismiss", async () => {
		const user = userEvent.setup();
		render(<PushPermissionBanner />);

		expect(screen.getByTestId("push-permission-banner")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Activar" }));
		expect(mockEnableDevicePush).toHaveBeenCalledTimes(1);

		await user.click(screen.getByRole("button", { name: "Ahora no" }));
		expect(useNotificationsStore.getState().pushPromptDismissed).toBe(true);
		expect(
			screen.queryByTestId("push-permission-banner"),
		).not.toBeInTheDocument();
	});
});
