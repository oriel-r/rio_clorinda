import { useEffect } from "react";
import { Outlet } from "react-router";
import {
	applyFontSizePreference,
	useFontSizeStore,
} from "@/stores/font-size.store";
import { applyTheme, useThemeStore } from "@/stores/theme.store";

export function RootLayout() {
	const theme = useThemeStore((state) => state.theme);
	const fontSize = useFontSizeStore((state) => state.fontSize);

	useEffect(() => {
		applyFontSizePreference(fontSize);
	}, [fontSize]);

	useEffect(() => {
		applyTheme(theme);

		if (
			theme !== "system" ||
			typeof window === "undefined" ||
			typeof window.matchMedia !== "function"
		) {
			return;
		}

		const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
		const handleChange = () => applyTheme("system");

		mediaQuery.addEventListener("change", handleChange);
		return () => mediaQuery.removeEventListener("change", handleChange);
	}, [theme]);

	return <Outlet />;
}
