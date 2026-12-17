import { createBrowserRouter, type RouteObject } from "react-router";
import { App } from "@/App";
import { RootLayout } from "@/routes/root-layout";
import { RouteErrorFallback } from "@/routes/route-error-fallback";

export const appRoutes: RouteObject[] = [
	{
		path: "/",
		Component: RootLayout,
		ErrorBoundary: RouteErrorFallback,
		children: [
			{
				index: true,
				Component: App,
			},
			{
				path: "*",
				Component: App,
			},
		],
	},
];

export function createAppRouter() {
	return createBrowserRouter(appRoutes);
}
