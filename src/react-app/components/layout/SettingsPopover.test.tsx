import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useNotificationsStore } from "@/features/notifications/notifications.store";
import { usePWAInstallStore } from "@/features/pwa/use-pwa-install";
import { useFontSizeStore } from "@/stores/font-size.store";
import { useThemeStore } from "@/stores/theme.store";
import { SettingsPopover } from "./SettingsPopover";

function resetStores() {
	window.localStorage.clear();
	useThemeStore.getState().setTheme("system");
	useFontSizeStore.getState().setFontSize("normal");
	usePWAInstallStore.setState({
		deferredPrompt: null,
		installed: false,
		isIOS: false,
		bannerSeen: false,
	});
	useNotificationsStore.getState().resetForTests();
}

beforeEach(resetStores);
afterEach(resetStores);

describe("SettingsPopover", () => {
	it("opens from the Ajustes gear button with system theme selected by default", async () => {
		const user = userEvent.setup();
		render(<SettingsPopover />);

		await user.click(screen.getByRole("button", { name: "Ajustes" }));

		expect(await screen.findByText("Ajustes")).toBeInTheDocument();
		expect(
			screen.getByRole("radio", { name: "Sistema" }),
		).toHaveAttribute("aria-checked", "true");
		expect(screen.getByRole("radio", { name: "Claro" })).toHaveAttribute(
			"aria-checked",
			"false",
		);
		expect(screen.getByRole("radio", { name: "Oscuro" })).toHaveAttribute(
			"aria-checked",
			"false",
		);
		expect(
			screen.getByRole("radio", { name: "Normal" }),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.getByRole("switch", { name: /Notificaciones del río/i }),
		).toHaveAttribute("aria-checked", "true");
		expect(screen.getByTestId("pwa-install-settings")).toBeInTheDocument();
	});

	it("applies the dark theme from the segmented control", async () => {
		const user = userEvent.setup();
		render(<SettingsPopover />);

		await user.click(screen.getByRole("button", { name: "Ajustes" }));
		const darkRadio = await screen.findByRole("radio", { name: "Oscuro" });
		await user.click(darkRadio);

		expect(useThemeStore.getState().theme).toBe("dark");
		expect(document.documentElement.classList.contains("dark")).toBe(true);
		expect(darkRadio).toHaveAttribute("aria-checked", "true");
	});

	it("applies the large font size from the segmented control", async () => {
		const user = userEvent.setup();
		render(<SettingsPopover />);

		await user.click(screen.getByRole("button", { name: "Ajustes" }));
		const largeRadio = await screen.findByRole("radio", { name: "Grande" });
		await user.click(largeRadio);

		expect(useFontSizeStore.getState().fontSize).toBe("large");
		expect(document.documentElement.dataset.fontSize).toBe("large");
		expect(largeRadio).toHaveAttribute("aria-checked", "true");
	});
});
