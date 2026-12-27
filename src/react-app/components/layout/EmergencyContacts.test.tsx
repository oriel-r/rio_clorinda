import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EmergencyContactsList } from "./EmergencyContacts";
import { MobileBottomBar } from "./MobileBottomBar";

describe("EmergencyContactsList", () => {
	it("muestra los grupos en orden de prioridad con llamada directa al número principal y oculta los números", () => {
		render(<EmergencyContactsList />);

		expect(
			screen
				.getAllByTestId(/^emergency-contact-/)
				.map((card) => card.dataset.testid),
		).toEqual([
			"emergency-contact-comando-emergencia",
			"emergency-contact-defensa-civil",
			"emergency-contact-bomberos",
			"emergency-contact-sipec",
			"emergency-contact-policia",
			"emergency-contact-refsa",
		]);

		const comandoCard = screen.getByTestId(
			"emergency-contact-comando-emergencia",
		);
		expect(
			within(comandoCard).getByText("Comando de Emergencia"),
		).toBeInTheDocument();
		expect(
			within(comandoCard).queryByText(/3718 688777/),
		).not.toBeInTheDocument();
		expect(within(comandoCard).queryByText(/WhatsApp/)).not.toBeInTheDocument();
		const comandoLink = within(comandoCard).getByRole("link", {
			name: "Escribir por WhatsApp a Comando de Emergencia al 3718 688777",
		});
		expect(comandoLink).toHaveAttribute("href", "https://wa.me/5493718688777");
		expect(comandoLink).toHaveAttribute("target", "_blank");
		expect(comandoLink).toHaveAttribute("rel", "noreferrer noopener");
		expect(comandoLink).toHaveClass("bg-primary");
		expect(comandoLink).not.toHaveClass("bg-emerald-700");

		expect(screen.getByText("Defensa Civil")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Llamar a Defensa Civil al 103" }),
		).toHaveAttribute("href", "tel:103");
		expect(
			screen.queryByRole("link", {
				name: "Llamar a Defensa Civil al 3704 434622",
			}),
		).not.toBeInTheDocument();

		expect(screen.getByText("Policía")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Llamar a Policía al 911" }),
		).toHaveAttribute("href", "tel:911");
		expect(
			screen.queryByRole("link", {
				name: "Llamar a Policía al (03718) 424-924",
			}),
		).not.toBeInTheDocument();

		expect(screen.getByText("SIPEC")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Llamar a SIPEC al 107" }),
		).toHaveAttribute("href", "tel:107");
		expect(
			screen.queryByRole("link", {
				name: "Llamar a SIPEC al (03718) 42-2800",
			}),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("link", {
				name: "Llamar a SIPEC al (03718) 42-1782",
			}),
		).not.toBeInTheDocument();

		expect(screen.getByText("Guardia de REFSA")).toBeInTheDocument();
		expect(
			screen.getByRole("link", {
				name: "Llamar a Guardia de REFSA al 0810-888-3333",
			}),
		).toHaveAttribute("href", "tel:08108883333");
		expect(
			screen.queryByRole("link", {
				name: "Llamar a Guardia de REFSA al 3704 439800",
			}),
		).not.toBeInTheDocument();

		expect(screen.getByText("Bomberos")).toBeInTheDocument();
		expect(
			screen.getByRole("link", {
				name: "Llamar a Bomberos al 3718 562269",
			}),
		).toHaveAttribute("href", "tel:+543718562269");
		expect(
			screen.queryByRole("link", {
				name: "Llamar a Bomberos al 3718 589224",
			}),
		).not.toBeInTheDocument();

		expect(
			screen.getAllByRole("button", { name: /^Ver números? de / }),
		).toHaveLength(6);
	});

	it("despliega y oculta el número de WhatsApp de Comando de Emergencia", async () => {
		const user = userEvent.setup();
		render(<EmergencyContactsList />);

		const comandoCard = screen.getByTestId(
			"emergency-contact-comando-emergencia",
		);
		const toggle = within(comandoCard).getByRole("button", {
			name: "Ver número de Comando de Emergencia",
		});
		expect(toggle).toHaveAttribute("aria-expanded", "false");

		await user.click(toggle);

		expect(toggle).toHaveAttribute("aria-expanded", "true");
		expect(
			within(comandoCard).getByRole("button", {
				name: "Ocultar número de Comando de Emergencia",
			}),
		).toBeInTheDocument();
		expect(within(comandoCard).getByText("3718 688777")).toBeInTheDocument();
		const links = within(comandoCard).getAllByRole("link", {
			name: "Escribir por WhatsApp a Comando de Emergencia al 3718 688777",
		});
		expect(links).toHaveLength(2);
		for (const link of links) {
			expect(link).toHaveAttribute("href", "https://wa.me/5493718688777");
			expect(link).toHaveAttribute("target", "_blank");
			expect(link).toHaveAttribute("rel", "noreferrer noopener");
		}

		await user.click(toggle);

		expect(toggle).toHaveAttribute("aria-expanded", "false");
		expect(
			within(comandoCard).queryByText("3718 688777"),
		).not.toBeInTheDocument();
	});

	it("despliega el número fijo alternativo de Defensa Civil", async () => {
		const user = userEvent.setup();
		render(<EmergencyContactsList />);

		const defensaCivilCard = screen.getByTestId(
			"emergency-contact-defensa-civil",
		);
		await user.click(
			within(defensaCivilCard).getByRole("button", {
				name: "Ver números de Defensa Civil",
			}),
		);

		expect(
			within(defensaCivilCard).getByRole("link", {
				name: "Llamar a Defensa Civil al 3704 434622",
			}),
		).toHaveAttribute("href", "tel:+543704434622");
		expect(within(defensaCivilCard).getByText("Línea fija")).toBeInTheDocument();
	});

	it("despliega todos los números de un grupo al tocar su nombre o + y los oculta de nuevo", async () => {
		const user = userEvent.setup();
		render(<EmergencyContactsList />);

		const sipecCard = screen.getByTestId("emergency-contact-sipec");
		const toggle = within(sipecCard).getByRole("button", {
			name: "Ver números de SIPEC",
		});
		expect(toggle).toHaveAttribute("aria-expanded", "false");

		await user.click(within(sipecCard).getByText("SIPEC"));

		expect(toggle).toHaveAttribute("aria-expanded", "true");
		expect(
			within(sipecCard).getByRole("button", {
				name: "Ocultar números de SIPEC",
			}),
		).toBeInTheDocument();
		expect(
			within(sipecCard).getAllByRole("link", {
				name: "Llamar a SIPEC al 107",
			}),
		).toHaveLength(2);
		expect(
			within(sipecCard).getByRole("link", {
				name: "Llamar a SIPEC al (03718) 42-2800",
			}),
		).toHaveAttribute("href", "tel:+543718422800");
		expect(
			within(sipecCard).getByRole("link", {
				name: "Llamar a SIPEC al (03718) 42-1782",
			}),
		).toHaveAttribute("href", "tel:+543718421782");

		const policiaCard = screen.getByTestId("emergency-contact-policia");
		expect(
			within(policiaCard).getByRole("button", {
				name: "Ver números de Policía",
			}),
		).toHaveAttribute("aria-expanded", "false");

		await user.click(toggle);

		expect(toggle).toHaveAttribute("aria-expanded", "false");
		expect(
			within(sipecCard).getByRole("button", {
				name: "Ver números de SIPEC",
			}),
		).toBeInTheDocument();
		expect(
			within(sipecCard).queryByRole("link", {
				name: "Llamar a SIPEC al (03718) 42-2800",
			}),
		).not.toBeInTheDocument();
	});
});

describe("MobileBottomBar", () => {
	it("muestra Teléfonos útiles en el lado derecho y avisa al seleccionarlo", async () => {
		const user = userEvent.setup();
		const onSelectTab = vi.fn();
		render(
			<MobileBottomBar
				activeTab="phones"
				onSelectTab={onSelectTab}
				onAddPoint={vi.fn()}
			/>,
		);

		const phonesTab = screen.getByRole("button", {
			name: "Teléfonos útiles",
		});
		expect(phonesTab).toHaveAttribute("aria-pressed", "true");

		await user.click(phonesTab);
		expect(onSelectTab).toHaveBeenCalledWith("phones");
	});

	it("muestra la pestaña Clima con badge de alerta cuando corresponde", async () => {
		const user = userEvent.setup();
		const onSelectTab = vi.fn();
		render(
			<MobileBottomBar
				activeTab={null}
				onSelectTab={onSelectTab}
				onAddPoint={vi.fn()}
				hasWeatherAlert
				weatherAlertSeverity="orange"
			/>,
		);

		const weatherTab = screen.getByRole("button", {
			name: "Clima (alerta activa)",
		});
		expect(
			screen.getByTestId("mobile-weather-alert-badge"),
		).toBeInTheDocument();

		await user.click(weatherTab);
		expect(onSelectTab).toHaveBeenCalledWith("weather");
	});

	it("mantiene el botón + centrado en una grilla simétrica de 3 columnas", () => {
		render(
			<MobileBottomBar
				activeTab={null}
				onSelectTab={vi.fn()}
				onAddPoint={vi.fn()}
			/>,
		);

		const bar = screen.getByTestId("mobile-bottom-bar");
		const grid = bar.firstElementChild as HTMLElement;
		expect(grid.className).toContain("grid-cols-[1fr_auto_1fr]");
		expect(grid.children).toHaveLength(3);
		expect(grid.children[0]).toContainElement(
			screen.getByRole("button", { name: "Niveles" }),
		);
		expect(grid.children[0]).toContainElement(
			screen.getByRole("button", { name: "Clima" }),
		);
		expect(grid.children[1]).toBe(
			screen.getByRole("button", { name: "Agregar punto en el mapa" }),
		);
		expect(grid.children[2]).toContainElement(
			screen.getByRole("button", { name: "Teléfonos útiles" }),
		);
	});
});
