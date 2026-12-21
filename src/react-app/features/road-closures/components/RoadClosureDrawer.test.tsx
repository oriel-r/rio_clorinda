import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RoadClosureDrawer } from "./RoadClosureDrawer";

const closure = {
	id: "san-ignacio-de-loyola",
	title: "Paso Internacional San Ignacio de Loyola",
	description: "Circulación cortada en el paso internacional.",
	lng: -57.724472,
	lat: -25.264306,
	startsAt: "2026-12-21T03:00:00.000Z",
	endsAt: null,
	createdAt: "2026-12-20T21:35:00.000Z",
	updatedAt: "2026-12-20T21:35:00.000Z",
};

describe("RoadClosureDrawer", () => {
	it("renders scheduled state, Argentine midnight time (00:00), description, and no directions button", () => {
		render(
			<RoadClosureDrawer
				closure={closure}
				state="scheduled"
				onClose={vi.fn()}
			/>,
		);

		expect(
			screen.getByRole("heading", {
				name: "Paso Internacional San Ignacio de Loyola",
			}),
		).toBeInTheDocument();
		expect(screen.getByText("Corte programado")).toBeInTheDocument();
		expect(screen.getByText(/00:00/)).toBeInTheDocument();
		expect(screen.getByText("Hasta nuevo aviso")).toBeInTheDocument();
		expect(screen.getByTestId("road-closure-description")).toHaveTextContent(
			"Circulación cortada en el paso internacional.",
		);
		expect(
			screen.queryByRole("link", { name: /Cómo llegar/i }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /Cómo llegar/i }),
		).not.toBeInTheDocument();
	});

	it("renders active state badge and reopening timestamp when endsAt is set", () => {
		render(
			<RoadClosureDrawer
				closure={{
					...closure,
					startsAt: null,
					endsAt: "2026-12-22T09:00:00.000Z",
					description: null,
				}}
				state="active"
				onClose={vi.fn()}
			/>,
		);

		expect(screen.getByText("Circulación cortada")).toBeInTheDocument();
		expect(screen.getByText("Vigente")).toBeInTheDocument();
		expect(screen.getByText(/06:00/)).toBeInTheDocument();
		expect(
			screen.queryByTestId("road-closure-description"),
		).not.toBeInTheDocument();
	});
});
