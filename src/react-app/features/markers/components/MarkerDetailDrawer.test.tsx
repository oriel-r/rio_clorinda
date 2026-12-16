import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MarkerDetailDrawer } from "./MarkerDetailDrawer";
import type { MarkerResponse } from "../../../../shared/markers";

const marker: MarkerResponse = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
	type: "calle-inundada",
	status: "active",
	moderationStatus: "approved",
	description: "Agua hasta la vereda, no pasan autos",
	lng: -57.7,
	lat: -25.28,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
	images: [],
};

function image(id: string, sortOrder: number) {
	return {
		id,
		key: `markers/${marker.id}/${id}.webp`,
		contentType: "image/webp" as const,
		sizeBytes: 1234,
		sortOrder,
		url: `/api/markers/${marker.id}/images/${id}`,
	};
}

describe("MarkerDetailDrawer", () => {
	it("shows the type as a pill, group, description and coordinates", () => {
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={vi.fn()} />,
		);
		expect(screen.getAllByText("Calle inundada").length).toBeGreaterThan(0);
		expect(
			document.querySelector('[data-slot="drawer-header"]'),
		).toHaveClass("sr-only");
		expect(screen.getByText("Peligros")).toBeInTheDocument();
		expect(screen.getByTestId("marker-description")).toHaveTextContent(
			"Agua hasta la vereda, no pasan autos",
		);
		expect(screen.getByTestId("marker-lat")).toHaveTextContent("-25.280000");
		expect(screen.getByTestId("marker-lng")).toHaveTextContent("-57.700000");
	});

	it("omits the description entirely when there is none", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, type: "sin-clasificar", description: null }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
			/>,
		);
		expect(screen.getAllByText("Sin especificar").length).toBeGreaterThan(0);
		expect(screen.queryByTestId("marker-description")).not.toBeInTheDocument();
		expect(screen.queryByText("Sin descripción")).not.toBeInTheDocument();
		expect(screen.queryByText("Peligros")).not.toBeInTheDocument();
		expect(screen.queryByText("Ayuda")).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Se solucionó" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Sigue igual" }),
		).not.toBeInTheDocument();
	});

	it("omits blank descriptions", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, description: "   " }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
			/>,
		);
		expect(screen.queryByTestId("marker-description")).not.toBeInTheDocument();
	});

	it("shows a large hero carousel linking to each marker image", () => {
		const images = [
			image("7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f61", 0),
			image("7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f62", 1),
			image("7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f63", 2),
		];
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, images }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
			/>,
		);
		expect(screen.getByTestId("marker-images")).toBeInTheDocument();
		expect(
			document.querySelector('[data-testid="marker-images"] li'),
		).toHaveClass("aspect-[4/3]");
		const links = screen.getAllByRole("link", {
			name: /Foto del marcador: Calle inundada/,
		});
		expect(links).toHaveLength(3);
		expect(links[0]).toHaveAttribute("href", images[0].url);
		expect(screen.getByText("1/3")).toBeInTheDocument();
	});

	it("renders no hero when the marker has no photos", () => {
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={vi.fn()} />,
		);
		expect(screen.queryByTestId("marker-images")).not.toBeInTheDocument();
	});

	it("shows both status buttons for hazard markers and reports changes", async () => {
		const onStatusChange = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer
				marker={marker}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onStatusChange={onStatusChange}
			/>,
		);
		const stillSame = screen.getByRole("button", { name: "Sigue igual" });
		const solved = screen.getByRole("button", { name: "Se solucionó" });
		expect(stillSame).toHaveAttribute("aria-pressed", "true");
		expect(solved).toHaveAttribute("aria-pressed", "false");

		await user.click(solved);
		expect(onStatusChange).toHaveBeenCalledWith(marker.id, "resolved");
		await user.click(stillSame);
		expect(onStatusChange).toHaveBeenCalledWith(marker.id, "active");
	});

	it("marks the resolved status as pressed and shows the Solucionado pill", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, status: "resolved" }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onStatusChange={vi.fn()}
			/>,
		);
		expect(screen.getByText("Solucionado")).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Se solucionó" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(screen.getByRole("button", { name: "Sigue igual" })).toHaveAttribute(
			"aria-pressed",
			"false",
		);
	});

	it("hides the status buttons for donation points", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, type: "punto-de-donaciones" }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onStatusChange={vi.fn()}
			/>,
		);
		expect(screen.queryByText("Ayuda")).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Se solucionó" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Sigue igual" }),
		).not.toBeInTheDocument();
	});

	it("disables the status buttons while updating and shows the error", () => {
		render(
			<MarkerDetailDrawer
				marker={marker}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onStatusChange={vi.fn()}
				isUpdatingStatus
				statusError="No se pudo actualizar el estado"
			/>,
		);
		expect(screen.getByRole("alert")).toHaveTextContent(
			"No se pudo actualizar el estado",
		);
		expect(screen.getByRole("button", { name: "Se solucionó" })).toBeDisabled();
		expect(screen.getByRole("button", { name: "Sigue igual" })).toBeDisabled();
	});

	it("deletes through the trash icon only after confirmation", async () => {
		const onDelete = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={onDelete} />,
		);
		const trash = screen.getByRole("button", { name: "Eliminar" });
		expect(trash.textContent?.trim()).toBe("");

		await user.click(trash);
		expect(onDelete).not.toHaveBeenCalled();
		await user.click(
			screen.getByRole("button", { name: "Confirmar eliminación" }),
		);
		expect(onDelete).toHaveBeenCalledWith(marker.id);
	});

	it("cancels the deletion confirmation", async () => {
		const onDelete = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={onDelete} />,
		);
		await user.click(screen.getByRole("button", { name: "Eliminar" }));
		await user.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(
			screen.queryByRole("button", { name: "Confirmar eliminación" }),
		).not.toBeInTheDocument();
		expect(onDelete).not.toHaveBeenCalled();
	});

	it("offers directions to the marker coordinates", async () => {
		const open = vi
			.spyOn(window, "open")
			.mockImplementation(() => ({} as Window));
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={vi.fn()} />,
		);

		await user.click(
			screen.getByRole("button", { name: "Cómo llegar a Calle inundada" }),
		);

		await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
		expect(open).toHaveBeenCalledWith(
			"https://www.google.com/maps/dir/?api=1&destination=-25.280000,-57.700000&travelmode=driving",
			"_blank",
		);
	});

	it("hides directions while confirming deletion", async () => {
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={vi.fn()} />,
		);

		expect(
			screen.getByRole("button", { name: "Cómo llegar a Calle inundada" }),
		).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Eliminar" }));
		expect(
			screen.queryByRole("button", { name: "Cómo llegar a Calle inundada" }),
		).not.toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(
			screen.getByRole("button", { name: "Cómo llegar a Calle inundada" }),
		).toBeInTheDocument();
	});
});
