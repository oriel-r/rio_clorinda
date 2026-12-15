import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	FONT_SIZE_SCALE,
	FONT_SIZE_STORAGE_KEY,
	applyFontSizePreference,
	useFontSizeStore,
} from "./font-size.store";

function readPersistedFontSize(): string {
	const raw = window.localStorage.getItem(FONT_SIZE_STORAGE_KEY);
	if (!raw) {
		throw new Error("expected persisted font size");
	}
	return JSON.parse(raw).state.fontSize as string;
}

beforeEach(() => {
	window.localStorage.clear();
	useFontSizeStore.getState().setFontSize("normal");
});

afterEach(() => {
	window.localStorage.clear();
	useFontSizeStore.getState().setFontSize("normal");
});

describe("useFontSizeStore", () => {
	it("defaults to the normal preference", () => {
		expect(useFontSizeStore.getState().fontSize).toBe("normal");
		expect(FONT_SIZE_SCALE).toEqual({ small: 1, normal: 1.125, large: 1.25 });
	});

	it("applies the preference to the root element and persists it", () => {
		useFontSizeStore.getState().setFontSize("large");

		expect(useFontSizeStore.getState().fontSize).toBe("large");
		expect(document.documentElement.dataset.fontSize).toBe("large");
		expect(readPersistedFontSize()).toBe("large");
	});

	it("rehydrates a previously persisted preference", async () => {
		window.localStorage.setItem(
			FONT_SIZE_STORAGE_KEY,
			JSON.stringify({ state: { fontSize: "small" }, version: 1 }),
		);

		await useFontSizeStore.persist.rehydrate();

		expect(useFontSizeStore.getState().fontSize).toBe("small");
		expect(document.documentElement.dataset.fontSize).toBe("small");
	});

	it("sanitizes corrupt persisted values back to the normal default", async () => {
		useFontSizeStore.getState().setFontSize("large");
		window.localStorage.setItem(
			FONT_SIZE_STORAGE_KEY,
			JSON.stringify({ state: { fontSize: "huge" }, version: 1 }),
		);

		await useFontSizeStore.persist.rehydrate();

		expect(useFontSizeStore.getState().fontSize).toBe("normal");
	});

	it("applyFontSizePreference reflects the preference on the root element", () => {
		applyFontSizePreference("small");

		expect(document.documentElement.dataset.fontSize).toBe("small");
	});
});
