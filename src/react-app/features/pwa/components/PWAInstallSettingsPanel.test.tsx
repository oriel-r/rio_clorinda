import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PWAInstallSettingsPanel } from "@/features/pwa/components/PWAInstallSettingsPanel";
import {
	type BeforeInstallPromptEventLike,
	usePWAInstallStore,
} from "@/features/pwa/use-pwa-install";

function createFakePromptEvent() {
	const prompt = vi.fn(async () => undefined);
	const event = new Event(
		"beforeinstallprompt",
	) as BeforeInstallPromptEventLike;
	Object.assign(event, {
		prompt,
		userChoice: Promise.resolve({ outcome: "accepted" as const, platform: "web" }),
	});
	return { event, prompt };
}

beforeEach(() => {
	window.localStorage.clear();
	usePWAInstallStore.setState({
		deferredPrompt: null,
		installed: false,
		isIOS: false,
		bannerSeen: false,
	});
});

describe("PWAInstallSettingsPanel", () => {
	it("renders nothing when the app is already installed", () => {
		usePWAInstallStore.setState({ installed: true });

		render(<PWAInstallSettingsPanel />);

		expect(
			screen.queryByTestId("pwa-install-settings"),
		).not.toBeInTheDocument();
	});

	it("prompts the install dialog when a deferred prompt is available", async () => {
		const user = userEvent.setup();
		const { event, prompt } = createFakePromptEvent();
		usePWAInstallStore.setState({ deferredPrompt: event });

		render(<PWAInstallSettingsPanel />);
		await user.click(
			screen.getByRole("button", { name: /Instalar app/ }),
		);

		expect(prompt).toHaveBeenCalledOnce();
	});

	it("shows manual instructions on iOS instead of a button", () => {
		usePWAInstallStore.setState({ isIOS: true });

		render(<PWAInstallSettingsPanel />);

		expect(screen.getByTestId("pwa-install-settings")).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /Instalar app/ }),
		).not.toBeInTheDocument();
	});

	it("shows generic browser-menu instructions when install is unavailable", () => {
		render(<PWAInstallSettingsPanel />);

		expect(screen.getByTestId("pwa-install-settings")).toBeInTheDocument();
		expect(
			screen.getByText(/menú ⋮ de tu navegador/),
		).toBeInTheDocument();
	});
});
