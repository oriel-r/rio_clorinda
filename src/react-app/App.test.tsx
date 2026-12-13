import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAppQueryClient } from "@/lib/query-client";
import { appRoutes } from "@/routes/router";
import { useThemeStore } from "@/stores/theme.store";

function createJsonResponse(payload: unknown, status = 200): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

function mockHealthyApi() {
	return vi
		.spyOn(globalThis, "fetch")
		.mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input.toString();
			if (url === "/api/health") {
				return createJsonResponse({
					status: "ok",
					timestamp: "2026-12-12T00:00:00.000Z",
				});
			}
			if (url === "/api/hello") {
				return createJsonResponse({
					message: "Hola desde mock",
				});
			}
			return createJsonResponse({ error: "Not Found" }, 404);
		});
}

function renderApp(initialEntries: string[] = ["/"]) {
	const queryClient = createAppQueryClient({
		queries: { retry: false },
	});
	const router = createMemoryRouter(appRoutes, { initialEntries });

	return render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
}

describe("App", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		useThemeStore.setState({ theme: "system" });
		document.documentElement.className = "";
		document.documentElement.style.colorScheme = "";
	});

	it("loads API status and refreshes endpoints when clicking Probar API", async () => {
		const fetchSpy = mockHealthyApi();
		const user = userEvent.setup();
		renderApp();

		expect(
			screen.getByRole("heading", { name: "Río Clorinda" }),
		).toBeInTheDocument();
		expect(await screen.findByText("API operativa")).toBeInTheDocument();
		expect(screen.getByText("Hola desde mock")).toBeInTheDocument();
		expect(fetchSpy).toHaveBeenCalledTimes(2);

		await user.click(screen.getByRole("button", { name: "Probar API" }));

		expect(await screen.findByText("API operativa")).toBeInTheDocument();
		expect(fetchSpy).toHaveBeenCalledTimes(4);
	});

	it("shows error state when API request fails", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
			createJsonResponse({ error: "Fallo simulado del servidor" }, 500),
		);

		renderApp();

		expect(await screen.findByText("Error de API")).toBeInTheDocument();
		expect(screen.getByText("Fallo simulado del servidor")).toBeInTheDocument();
	});

	it("cycles theme via Zustand store and toggles .dark class", async () => {
		mockHealthyApi();
		const user = userEvent.setup();
		renderApp();

		expect(await screen.findByText("API operativa")).toBeInTheDocument();

		const themeButton = screen.getByRole("button", {
			name: /Cambiar tema/i,
		});
		await user.click(themeButton);
		expect(useThemeStore.getState().theme).toBe("light");
		expect(document.documentElement.classList.contains("dark")).toBe(false);

		await user.click(themeButton);
		expect(useThemeStore.getState().theme).toBe("dark");
		expect(document.documentElement.classList.contains("dark")).toBe(true);
	});

	it("opens mobile bottom sheet Drawer when clicking Detalles", async () => {
		mockHealthyApi();
		const user = userEvent.setup();
		renderApp();

		expect(await screen.findByText("API operativa")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Detalles" }));

		expect(await screen.findByText("Estado del entorno")).toBeInTheDocument();
		expect(screen.getByText("2026-12-12T00:00:00.000Z")).toBeInTheDocument();
	});
});
