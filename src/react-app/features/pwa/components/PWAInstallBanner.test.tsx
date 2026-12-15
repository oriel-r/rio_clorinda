import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PWAInstallBanner } from "@/features/pwa/components/PWAInstallBanner";
import {
	type BeforeInstallPromptEventLike,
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

function resetStore(
	overrides: {
		deferredPrompt?: BeforeInstallPromptEventLike | null;
		installed?: boolean;
		isIOS?: boolean;
		bannerSeen?: boolean;
	} = {},
) {
	usePWAInstallStore.setState({
		deferredPrompt: null,
		installed: false,
		isIOS: false,
		bannerSeen: false,
		...overrides,
	});
}

beforeEach(() => {
	window.localStorage.clear();
	resetStore();
});

describe("PWAInstallBanner", () => {
	it("renders nothing when the banner was already seen or the app is installed", () => {
		resetStore({ bannerSeen: true });
		const { rerender } = render(<PWAInstallBanner />);
		expect(screen.queryByTestId("pwa-install-banner")).not.toBeInTheDocument();

		resetStore({ bannerSeen: false, installed: true });
		rerender(<PWAInstallBanner />);
		expect(screen.queryByTestId("pwa-install-banner")).not.toBeInTheDocument();
	});

	it("shows manual browser-menu instructions on the first run when no prompt is available", () => {
		render(<PWAInstallBanner />);
		expect(screen.getByTestId("pwa-install-banner")).toBeInTheDocument();
		expect(screen.getByText("«Instalar aplicación»")).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Instalar" }),
		).not.toBeInTheDocument();
	});

	it("shows the install action on the first run when a prompt is available", async () => {
		const user = userEvent.setup();
		const { event, prompt } = createFakePromptEvent("accepted");
		resetStore({ deferredPrompt: event });

		render(<PWAInstallBanner />);
		expect(screen.getByTestId("pwa-install-banner")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Instalar" }));

		expect(prompt).toHaveBeenCalledOnce();
		expect(usePWAInstallStore.getState().bannerSeen).toBe(true);
	});

	it("dismisses permanently with the close button", async () => {
		const user = userEvent.setup();
		const { event } = createFakePromptEvent();
		resetStore({ deferredPrompt: event });

		render(<PWAInstallBanner />);
		await user.click(screen.getByRole("button", { name: "Descartar" }));

		expect(screen.queryByTestId("pwa-install-banner")).not.toBeInTheDocument();
		expect(usePWAInstallStore.getState().bannerSeen).toBe(true);
	});

	it("shows manual install instructions on iOS", () => {
		resetStore({ isIOS: true });

		render(<PWAInstallBanner />);

		expect(screen.getByTestId("pwa-install-banner")).toBeInTheDocument();
		expect(screen.getByText("Compartir")).toBeInTheDocument();
		expect(
			screen.getByText("«Agregar a pantalla de inicio»"),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Instalar" }),
		).not.toBeInTheDocument();
	});
});
