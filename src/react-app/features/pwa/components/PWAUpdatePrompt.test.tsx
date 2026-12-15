import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PWAUpdatePrompt } from "@/features/pwa/components/PWAUpdatePrompt";
import { usePWAUpdateStore } from "@/features/pwa/pwa-update.store";

beforeEach(() => {
	usePWAUpdateStore.setState({ updateReady: false, applyUpdate: null });
});

describe("PWAUpdatePrompt", () => {
	it("renders nothing until an update is ready", () => {
		render(<PWAUpdatePrompt />);

		expect(
			screen.queryByTestId("pwa-update-prompt"),
		).not.toBeInTheDocument();
	});

	it("applies the waiting update when Recargar is clicked", async () => {
		const user = userEvent.setup();
		const applyUpdate = vi.fn(async () => undefined);
		usePWAUpdateStore.getState().markUpdateReady(applyUpdate);

		render(<PWAUpdatePrompt />);
		await user.click(screen.getByRole("button", { name: "Recargar" }));

		expect(applyUpdate).toHaveBeenCalledOnce();
	});
});
