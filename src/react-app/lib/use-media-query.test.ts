import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useIsCompactViewport, useMediaQuery } from "@/lib/use-media-query";

function createMediaQueryList(matches: boolean): MediaQueryList {
	return {
		matches,
		media: "(max-width: 639px)",
		onchange: null,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
		addListener: vi.fn(),
		removeListener: vi.fn(),
		dispatchEvent: vi.fn(),
	} as unknown as MediaQueryList;
}

describe("use-media-query", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("uses matchMedia when available and subscribes to changes", () => {
		const mediaQuery = createMediaQueryList(true);
		vi.stubGlobal("matchMedia", vi.fn(() => mediaQuery));

		const { result } = renderHook(() => useIsCompactViewport());

		expect(result.current).toBe(true);
		expect(mediaQuery.addEventListener).toHaveBeenCalledWith(
			"change",
			expect.any(Function),
		);
	});

	it("falls back to window width when matchMedia is unavailable", () => {
		vi.stubGlobal("matchMedia", undefined);
		const originalWidth = window.innerWidth;
		Object.defineProperty(window, "innerWidth", {
			configurable: true,
			value: 390,
		});

		const { result } = renderHook(() => useMediaQuery("(max-width: 639px)"));

		expect(result.current).toBe(true);
		Object.defineProperty(window, "innerWidth", {
			configurable: true,
			value: originalWidth,
		});
	});
});
