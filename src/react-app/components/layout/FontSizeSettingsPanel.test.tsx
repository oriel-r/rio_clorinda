import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	FONT_SIZE_STORAGE_KEY,
	useFontSizeStore,
} from "@/stores/font-size.store";
import { FontSizeSettingsPanel } from "./FontSizeSettingsPanel";

beforeEach(() => {
	window.localStorage.clear();
	useFontSizeStore.getState().setFontSize("normal");
});

afterEach(() => {
	window.localStorage.clear();
	useFontSizeStore.getState().setFontSize("normal");
});

describe("FontSizeSettingsPanel", () => {
	it("marks the normal preference as checked by default", () => {
		render(<FontSizeSettingsPanel />);

		expect(
			screen.getByRole("radio", { name: /Normal/ }),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.getByRole("radio", { name: /Pequeño/ }),
		).toHaveAttribute("aria-checked", "false");
		expect(
			screen.getByRole("radio", { name: /Grande/ }),
		).toHaveAttribute("aria-checked", "false");
	});

	it("selects a preference on click and persists the choice", async () => {
		const user = userEvent.setup();
		render(<FontSizeSettingsPanel />);

		const largeOption = screen.getByRole("radio", { name: /Grande/ });
		await user.click(largeOption);

		expect(largeOption).toHaveAttribute("aria-checked", "true");
		expect(useFontSizeStore.getState().fontSize).toBe("large");
		expect(document.documentElement.dataset.fontSize).toBe("large");

		const raw = window.localStorage.getItem(FONT_SIZE_STORAGE_KEY);
		expect(raw).toBeTruthy();
		const persisted = JSON.parse(raw ?? "{}") as {
			state: { fontSize: string };
		};
		expect(persisted.state.fontSize).toBe("large");
	});
});
