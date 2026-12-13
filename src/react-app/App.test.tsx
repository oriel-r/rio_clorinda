import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

function createJsonResponse(payload: unknown, status = 200): Response {
	return new Response(JSON.stringify(payload), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

describe("App", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("loads API status and refreshes endpoints when clicking Probar API", async () => {
		const fetchSpy = vi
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

		const user = userEvent.setup();
		render(<App />);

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

		render(<App />);

		expect(await screen.findByText("Error de API")).toBeInTheDocument();
		expect(screen.getByText("Fallo simulado del servidor")).toBeInTheDocument();
	});
});
