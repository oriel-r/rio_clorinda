import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MarkerDetailDrawer } from "./MarkerDetailDrawer";

const marker = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
	lng: -57.7,
	lat: -25.28,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
};

describe("MarkerDetailDrawer", () => {
	it("shows coordinates", () => {
		render(
			<MarkerDetailDrawer marker={marker} onClose={vi.fn()} onDelete={vi.fn()} />,
		);
		expect(screen.getByTestId("marker-lat")).toHaveTextContent("-25.280000");
		expect(screen.getByTestId("marker-lng")).toHaveTextContent("-57.700000");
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
