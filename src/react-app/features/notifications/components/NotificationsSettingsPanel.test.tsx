import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePWAInstallStore } from "@/features/pwa/use-pwa-install";
import { useNotificationsStore } from "../notifications.store";
import { NotificationsSettingsPanel } from "./NotificationsSettingsPanel";

vi.mock("../use-notifications", () => ({
	useNotificationsActions: () => ({
		setNotificationsEnabled: vi.fn(async (next: boolean) => {
			useNotificationsStore.getState().setEnabled(next);
		}),
		setMarkerFollowUpsEnabled: vi.fn(async (next: boolean) => {
			useNotificationsStore.getState().setMarkerFollowUpsEnabled(next);
		}),
		enableDevicePush: vi.fn(async () => true),
		dismissPushPrompt: vi.fn(),
		dismissInAppNotice: vi.fn(),
	}),
}));

describe("NotificationsSettingsPanel", () => {
	beforeEach(() => {
		window.localStorage.clear();
		useNotificationsStore.getState().resetForTests();
		usePWAInstallStore.setState({
			deferredPrompt: null,
			installed: false,
			isIOS: false,
			bannerSeen: false,
		});
	});

	afterEach(() => {
		window.localStorage.clear();
		useNotificationsStore.getState().resetForTests();
	});

	it("renders master switch checked by default with secondary push button when permission is default", () => {
		useNotificationsStore.getState().setPushRuntimeState({
			pushSupported: true,
			pushServerEnabled: true,
			permission: "default",
			isSubscribed: false,
		});

		render(<NotificationsSettingsPanel />);
		const toggle = screen.getByRole("switch", {
			name: /Notificaciones del río/i,
		});
		expect(toggle).toHaveAttribute("aria-checked", "true");
		expect(
			screen.getByRole("button", { name: "Activar con la app cerrada" }),
		).toBeInTheDocument();
	});

	it("shows iOS install guidance when running on iOS outside standalone mode", () => {
		useNotificationsStore.getState().setPushRuntimeState({
			pushSupported: true,
			pushServerEnabled: true,
			permission: "default",
			isSubscribed: false,
		});
		usePWAInstallStore.setState({ isIOS: true, installed: false });

		render(<NotificationsSettingsPanel />);
		expect(screen.getByText(/En iOS, instalala/i)).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Activar con la app cerrada" }),
		).not.toBeInTheDocument();
	});

	it("shows blocked permission guidance and toggles off cleanly", async () => {
		const user = userEvent.setup();
		useNotificationsStore.getState().setPushRuntimeState({
			pushSupported: true,
			pushServerEnabled: true,
			permission: "denied",
			isSubscribed: false,
		});

		render(<NotificationsSettingsPanel />);
		expect(screen.getByText(/permiso del navegador está bloqueado/i)).toBeInTheDocument();

		const toggle = screen.getByRole("switch", {
			name: /Notificaciones del río/i,
		});
		await user.click(toggle);
		expect(useNotificationsStore.getState().enabled).toBe(false);
		expect(
			screen.getByText(/Desactivadas en la app y en este dispositivo/i),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("switch", { name: /Seguimiento de mis puntos/i }),
		).not.toBeInTheDocument();
	});

	it("toggles marker follow-up notifications independently when master switch is on", async () => {
		const user = userEvent.setup();
		render(<NotificationsSettingsPanel />);
		const followUpToggle = screen.getByRole("switch", {
			name: /Seguimiento de mis puntos/i,
		});
		expect(followUpToggle).toHaveAttribute("aria-checked", "true");
		await user.click(followUpToggle);
		expect(useNotificationsStore.getState().markerFollowUpsEnabled).toBe(false);
	});
});
