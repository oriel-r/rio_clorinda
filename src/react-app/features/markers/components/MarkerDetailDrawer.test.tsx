import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MarkerDetailDrawer } from "./MarkerDetailDrawer";
import type { MarkerResponse } from "../../../../shared/markers";

const marker: MarkerResponse = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
	type: "calle-inundada",
	description: "Agua hasta la vereda, no pasan autos",
	lng: -57.7,
	lat: -25.28,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
	images: [],
};

describe("MarkerDetailDrawer", () => {
	it("shows the type label, group, description and coordinates", () => {
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={vi.fn()} />,
		);
		expect(screen.getByText("Calle inundada")).toBeInTheDocument();
		expect(screen.getByText("Peligros")).toBeInTheDocument();
		expect(screen.getByTestId("marker-description")).toHaveTextContent(
			"Agua hasta la vereda, no pasan autos",
		);
		expect(screen.getByTestId("marker-lat")).toHaveTextContent("-25.280000");
		expect(screen.getByTestId("marker-lng")).toHaveTextContent("-57.700000");
	});

	it("shows fallbacks for legacy markers without a description", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, type: "sin-clasificar", description: null }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
			/>,
		);
		expect(screen.getByText("Sin especificar")).toBeInTheDocument();
		expect(screen.getByTestId("marker-description")).toHaveTextContent(
			"Sin descripción",
		);
		expect(screen.queryByText("Peligros")).not.toBeInTheDocument();
		expect(screen.queryByText("Ayuda")).not.toBeInTheDocument();
	});

	it("shows a gallery linking to each marker image", () => {
		const imageId = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f61";
		render(
			<MarkerDetailDrawer
				marker={{
					...marker,
					images: [
						{
							id: imageId,
							key: `markers/${marker.id}/${imageId}.webp`,
							contentType: "image/webp",
							sizeBytes: 1234,
							sortOrder: 0,
							url: `/api/markers/${marker.id}/images/${imageId}`,
						},
					],
				}}
				onClose={vi.fn()}
				onDelete={vi.fn()}
			/>,
		);
		const link = screen.getByRole("link", {
			name: /Foto del marcador: Calle inundada/,
		});
		expect(link).toHaveAttribute(
			"href",
			`/api/markers/${marker.id}/images/${imageId}`,
		);
		expect(screen.getByTestId("marker-images")).toBeInTheDocument();
	});

	it("requires confirmation before deleting", async () => {
		const onDelete = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={onDelete} />,
		);
		await user.click(screen.getByRole("button", { name: "Eliminar" }));
		expect(onDelete).not.toHaveBeenCalled();
		await user.click(
			screen.getByRole("button", { name: "Confirmar eliminación" }),
		);
		expect(onDelete).toHaveBeenCalledWith(marker.id);
	});
});
