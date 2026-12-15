import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EmergencyContactsList } from "./EmergencyContacts";
import { MobileBottomBar } from "./MobileBottomBar";

describe("EmergencyContactsList", () => {
	it("muestra Policía, SIPEC, Guardia de REFSA y Bomberos con sus números", () => {
		render(<EmergencyContactsList />);

		expect(screen.getByText("Policía")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Llamar a Policía al 911" }),
		).toHaveAttribute("href", "tel:911");

		expect(screen.getByText("SIPEC")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Llamar a SIPEC al 107" }),
		).toHaveAttribute("href", "tel:107");

		expect(screen.getByText("Guardia de REFSA")).toBeInTheDocument();
		expect(
			screen.getByRole("link", {
				name: "Llamar a Guardia de REFSA al 0810-888-3333",
			}),
		).toHaveAttribute("href", "tel:08108883333");
		expect(
			screen.getByRole("link", {
				name: "Llamar a Guardia de REFSA al 3704 439800",
			}),
		).toHaveAttribute("href", "tel:+543704439800");

		expect(screen.getByText("Bomberos")).toBeInTheDocument();
		expect(
			screen.getByRole("link", {
				name: "Llamar a Bomberos al 3718 562269",
			}),
		).toHaveAttribute("href", "tel:+543718562269");
		expect(
			screen.getByRole("link", {
				name: "Llamar a Bomberos al 3718 589224",
			}),
		).toHaveAttribute("href", "tel:+543718589224");
	});
});

describe("MobileBottomBar", () => {
	it("muestra Emergencias en el lado derecho y avisa al seleccionarlo", async () => {
		const user = userEvent.setup();
		const onSelectTab = vi.fn();
		render(
			<MobileBottomBar
				activeTab="emergencies"
				onSelectTab={onSelectTab}
				onAddPoint={vi.fn()}
			/>,
		);

		const emergenciesTab = screen.getByRole("button", {
			name: "Emergencias",
		});
		expect(emergenciesTab).toHaveAttribute("aria-pressed", "true");

		await user.click(emergenciesTab);
		expect(onSelectTab).toHaveBeenCalledWith("emergencies");
	});
});
