import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TurnstileWidget } from "./TurnstileWidget";

describe("TurnstileWidget", () => {
	afterEach(() => {
		delete window.turnstile;
		vi.restoreAllMocks();
	});

	it("renders the widget with the report action and forwards the token", async () => {
		const onToken = vi.fn();
		let capturedCallback: ((token: string) => void) | undefined;
		const renderWidget = vi.fn(
			(
				_container: HTMLElement,
				options: { sitekey: string; action?: string; callback?: (token: string) => void },
			) => {
				capturedCallback = options.callback;
				expect(options.sitekey).toBe("site-key");
				expect(options.action).toBe("report-marker");
				return "widget-1";
			},
		);
		window.turnstile = {
			render: renderWidget,
			remove: vi.fn(),
		};

		render(<TurnstileWidget siteKey="site-key" onToken={onToken} />);
		await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1));

		capturedCallback?.("token-123");
		expect(onToken).toHaveBeenCalledWith("token-123");
	});

	it("shows an explicit message without a site key", () => {
		render(<TurnstileWidget siteKey="" onToken={vi.fn()} />);
		expect(screen.getByRole("alert")).toHaveTextContent(/verificación no está disponible/i);
	});

	it("lets the user retry when the Turnstile script fails to load", async () => {
		const onFailure = vi.fn();
		const onToken = vi.fn();
		let capturedScript: HTMLScriptElement | undefined;
		const appendSpy = vi
			.spyOn(document.head, "appendChild")
			.mockImplementation((node) => {
				if (node instanceof HTMLScriptElement) {
					capturedScript = node;
				}
				return node;
			});

		render(
			<TurnstileWidget
				siteKey="site-key"
				onToken={onToken}
				onFailure={onFailure}
			/>,
		);
		await waitFor(() => expect(capturedScript).toBeDefined());

		act(() => {
			capturedScript?.onerror?.(new Event("error"));
		});

		expect(
			await screen.findByText(/No se pudo cargar la verificación/i),
		).toBeInTheDocument();
		expect(onFailure).toHaveBeenCalledTimes(1);

		appendSpy.mockRestore();
		const renderWidget = vi.fn(() => "widget-retry");
		window.turnstile = {
			render: renderWidget,
			remove: vi.fn(),
		};

		const user = userEvent.setup();
		await user.click(screen.getByRole("button", { name: "Reintentar" }));
		await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1));
	});
});
