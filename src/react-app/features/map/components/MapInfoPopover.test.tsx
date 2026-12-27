import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { MapInfoPopover } from "./MapInfoPopover";

describe("MapInfoPopover", () => {

	it("opens with map attribution, community data notice, and contact links", async () => {
		const user = userEvent.setup();
		render(<MapInfoPopover />);

		await user.click(
			screen.getByRole("button", {
				name: "Información del mapa y contacto",
			}),
		);

		expect(await screen.findByText("Información")).toBeInTheDocument();

		expect(screen.getByRole("link", { name: "Protomaps" })).toHaveAttribute(
			"href",
			"https://protomaps.com",
		);
		expect(
			screen.getByRole("link", { name: "OpenStreetMap" }),
		).toHaveAttribute("href", "https://openstreetmap.org/copyright");
		expect(
			screen.getByRole("link", { name: "Copernicus Sentinel data" }),
		).toHaveAttribute("href", "https://dataspace.copernicus.eu");

		expect(
			screen.getByText("Datos comunitarios y no oficiales"),
		).toBeInTheDocument();
		expect(
			screen.getByText(/referencia complementaria/i),
		).toBeInTheDocument();
		expect(screen.getByText("Hecho por Oriel")).toBeInTheDocument();

		expect(
			screen.getByRole("link", { name: "Instagram de Oriel" }),
		).toHaveAttribute("href", "https://instagram.com/oriel.r");
		expect(
			screen.getByRole("link", { name: "Sitio web de Oriel" }),
		).toHaveAttribute("href", "https://oriel.is-a.dev");
		expect(
			screen.getByRole("link", { name: "WhatsApp de Oriel" }),
		).toHaveAttribute("href", "https://wa.me/543718446327");
	});
});
