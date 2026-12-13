import { createBrowserRouter, type RouteObject } from "react-router";
import { App } from "@/App";
import { RootLayout } from "@/routes/root-layout";

export const appRoutes: RouteObject[] = [
	{
		path: "/",
		Component: RootLayout,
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
