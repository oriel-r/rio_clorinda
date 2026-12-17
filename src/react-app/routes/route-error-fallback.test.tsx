import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RouteErrorFallback } from "@/routes/route-error-fallback";

function ThrowingRoute({ message }: { message: string }): never {
	throw new Error(message);
}

function renderError(message: string) {
	const router = createMemoryRouter(
		[
			{
				path: "/",
				ErrorBoundary: RouteErrorFallback,
				Component: () => <ThrowingRoute message={message} />,
			},
		],
		{ initialEntries: ["/"] },
	);
	return render(<RouterProvider router={router} />);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("RouteErrorFallback", () => {
	it("explains the stale-version recovery for chunk load errors", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);

		renderError(
			"error loading dynamically imported module: https://clorindaenalerta.com/assets/MapExperience-D3-QPC3k.js",
		);

		expect(
			await screen.findByRole("heading", {
				name: "No pudimos cargar la aplicación",
			}),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Recargar" })).toBeInTheDocument();
	});

	it("shows a generic retry message for unrelated failures", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);

		renderError("Unexpected render failure");

		expect(
			await screen.findByRole("heading", {
				name: "Ocurrió un error inesperado",
			}),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Recargar" })).toBeInTheDocument();
	});
});
