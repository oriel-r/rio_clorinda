import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopSidebar } from "@/components/layout/DesktopSidebar";
import type { DesktopSidebarSection } from "@/stores/desktop-sidebar.store";

function Harness({
	initialSection = "levels",
	isAddingPoint = false,
	hasWeatherAlert = false,
	weatherAlertSeverity = null,
	onAddPoint = vi.fn(),
}: {
	initialSection?: DesktopSidebarSection | null;
	isAddingPoint?: boolean;
	hasWeatherAlert?: boolean;
	weatherAlertSeverity?: "yellow" | "orange" | "red" | null;
	onAddPoint?: () => void;
}) {
	const [activeSection, setActiveSection] =
		useState<DesktopSidebarSection | null>(initialSection);

	return (
		<DesktopSidebar
			activeSection={activeSection}
			onSelectSection={setActiveSection}
			onToggleSection={(section) =>
				setActiveSection((prev) => (prev === section ? null : section))
			}
			onAddPoint={onAddPoint}
			isAddingPoint={isAddingPoint}
			hasWeatherAlert={hasWeatherAlert}
			weatherAlertSeverity={weatherAlertSeverity}
			renderLevels={() => <div>Contenido de niveles</div>}
			renderWeather={() => <div>Contenido de clima</div>}
			renderPhones={() => <div>Contenido de teléfonos</div>}
			renderInfo={() => <div>Contenido de información</div>}
			renderSettings={() => <div>Contenido de ajustes</div>}
		/>
	);
}

describe("DesktopSidebar", () => {
	afterEach(() => {
		document.documentElement.style.removeProperty("--desktop-drawer-progress");
		delete document.documentElement.dataset.desktopSidebar;
	});

	it("renders rail sections, bottom info, and top add CTA with initial levels drawer open", () => {
		render(<Harness />);

		const rail = screen.getByTestId("desktop-sidebar-rail");
		expect(
			within(rail).getByRole("button", { name: "Agregar punto en el mapa" }),
		).toBeInTheDocument();
		expect(
			within(rail).getByRole("button", { name: "Niveles" }),
		).toHaveAttribute("aria-expanded", "true");
		expect(
			within(rail).getByRole("button", { name: "Clima" }),
		).toHaveAttribute("aria-expanded", "false");
		expect(
			within(rail).getByRole("button", { name: "Teléfonos útiles" }),
		).toHaveAttribute("aria-expanded", "false");
		const infoButton = within(rail).getByRole("button", {
			name: "Información del mapa y contacto",
		});
		const settingsButton = within(rail).getByRole("button", {
			name: "Ajustes",
		});
		expect(infoButton).toHaveAttribute("aria-expanded", "false");
		expect(settingsButton).toHaveAttribute("aria-expanded", "false");
		expect(
			infoButton.compareDocumentPosition(settingsButton) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();

		const drawer = screen.getByTestId("desktop-sidebar-drawer");
		expect(drawer).toHaveAttribute("data-section", "levels");
		expect(drawer).toHaveTextContent("Niveles del río");
		expect(drawer).toHaveTextContent("Contenido de niveles");
		expect(document.documentElement.dataset.desktopSidebar).toBe("mounted");
		expect(
			document.documentElement.style.getPropertyValue(
				"--desktop-drawer-progress",
			),
		).toBe("1");
	});

	it("switches sections, collapses via active button, close button, handle, and Escape", async () => {
		const user = userEvent.setup();
		render(<Harness />);

		const rail = screen.getByTestId("desktop-sidebar-rail");
		const climaBtn = within(rail).getByRole("button", { name: "Clima" });
		const phonesBtn = within(rail).getByRole("button", {
			name: "Teléfonos útiles",
		});
		const infoBtn = within(rail).getByRole("button", {
			name: "Información del mapa y contacto",
		});

		await user.click(climaBtn);
		expect(screen.getByTestId("desktop-sidebar-drawer")).toHaveAttribute(
			"data-section",
			"weather",
		);
		expect(screen.getByText("Contenido de clima")).toBeInTheDocument();

		await user.click(climaBtn);
		expect(
			screen.queryByTestId("desktop-sidebar-drawer"),
		).not.toBeInTheDocument();
		expect(
			document.documentElement.style.getPropertyValue(
				"--desktop-drawer-progress",
			),
		).toBe("0");

		await user.click(phonesBtn);
		expect(screen.getByTestId("desktop-sidebar-drawer")).toHaveAttribute(
			"data-section",
			"phones",
		);
		await user.click(
			screen.getByRole("button", { name: "Cerrar teléfonos útiles" }),
		);
		expect(
			screen.queryByTestId("desktop-sidebar-drawer"),
		).not.toBeInTheDocument();

		await user.click(infoBtn);
		expect(screen.getByTestId("desktop-sidebar-drawer")).toHaveAttribute(
			"data-section",
			"info",
		);
		await user.click(screen.getByTestId("desktop-sidebar-collapse-handle"));
		expect(
			screen.queryByTestId("desktop-sidebar-drawer"),
		).not.toBeInTheDocument();

		await user.click(infoBtn);
		expect(screen.getByTestId("desktop-sidebar-drawer")).toBeInTheDocument();
		await user.keyboard("{Escape}");
		expect(
			screen.queryByTestId("desktop-sidebar-drawer"),
		).not.toBeInTheDocument();

		const settingsBtn = within(rail).getByRole("button", { name: "Ajustes" });
		await user.click(settingsBtn);
		expect(screen.getByTestId("desktop-sidebar-drawer")).toHaveAttribute(
			"data-section",
			"settings",
		);
		expect(screen.getByText("Contenido de ajustes")).toBeInTheDocument();
		await user.click(
			screen.getByRole("button", { name: "Cerrar ajustes" }),
		);
		expect(
			screen.queryByTestId("desktop-sidebar-drawer"),
		).not.toBeInTheDocument();
	});

	it("shows the weather alert badge and forwards add-marker clicks", async () => {
		const user = userEvent.setup();
		const onAddPoint = vi.fn();
		render(
			<Harness
				hasWeatherAlert
				weatherAlertSeverity="orange"
				onAddPoint={onAddPoint}
			/>,
		);

		expect(
			screen.getByRole("button", { name: "Clima (alerta activa)" }),
		).toBeInTheDocument();
		expect(screen.getByTestId("desktop-weather-alert-badge")).toBeVisible();

		await user.click(
			screen.getByRole("button", { name: "Agregar punto en el mapa" }),
		);
		expect(onAddPoint).toHaveBeenCalledTimes(1);
	});
});
