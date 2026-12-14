import { useSyncExternalStore } from "react";

const COMPACT_QUERY = "(max-width: 639px)";

function getMatchMedia(query: string): MediaQueryList | null {
	if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
		return null;
	}
	return window.matchMedia(query);
}

export function useMediaQuery(query: string): boolean {
	return useSyncExternalStore(
		(onStoreChange) => {
			const mediaQuery = getMatchMedia(query);
			if (!mediaQuery) {
				if (typeof window === "undefined") {
					return () => {};
				}
				window.addEventListener("resize", onStoreChange);
				return () => window.removeEventListener("resize", onStoreChange);
			}
			mediaQuery.addEventListener("change", onStoreChange);
			return () => mediaQuery.removeEventListener("change", onStoreChange);
		},
		() => {
			const mediaQuery = getMatchMedia(query);
			if (mediaQuery) {
				return mediaQuery.matches;
			}
			if (typeof window !== "undefined") {
				const maxWidthMatch = query.match(/\(max-width:\s*(\d+)px\)/);
				if (maxWidthMatch) {
					return window.innerWidth <= Number(maxWidthMatch[1]);
				}
			}
			return false;
		},
		() => false,
	);
}

export function useIsCompactViewport(): boolean {
	return useMediaQuery(COMPACT_QUERY);
}
