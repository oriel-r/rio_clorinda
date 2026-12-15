import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PumpingStationDrawer } from "./PumpingStationDrawer";

const station = {
	id: "zanjon-centrico",
	name: "Estación Zanjón",
	lng: -57.71,
	lat: -25.28,
	status: "running" as const,
	statusUpdatedAt: "2026-12-15T10:00:00.000Z",
};

const history = Array.from({ length: 6 }, (_, index) => ({
	id: `e${index}`,
	status: index % 2 === 0 ? ("running" as const) : ("stopped" as const),
	createdAt: `2026-12-15T1${index}:00:00.000Z`,
}));

function setup(overrides: Partial<Parameters<typeof PumpingStationDrawer>[0]> = {}) {
	const onSaveStatus = vi.fn();
	render(
		<PumpingStationDrawer
			station={station}
			history={history}
			onClose={() => {}}
			onSaveStatus={onSaveStatus}
			{...overrides}
		/>,
	);
	return { onSaveStatus };
}

describe("PumpingStationDrawer", () => {
	it("shows a short history and expands it on demand", async () => {
		const user = userEvent.setup();
		setup();
		const list = screen.getByTestId("pumping-station-history");
		expect(within(list).getAllByRole("listitem")).toHaveLength(3);
		await user.click(screen.getByRole("button", { name: "Ver más (3)" }));
		expect(within(list).getAllByRole("listitem")).toHaveLength(6);
		expect(list.className).toContain("overflow-y-auto");
		expect(screen.getByRole("button", { name: "Ver menos" })).toBeInTheDocument();
	});

	it("only saves after choosing a status and pressing Guardar", async () => {
		const user = userEvent.setup();
		const { onSaveStatus } = setup();
		expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull();
		await user.click(screen.getByRole("button", { name: "Actualizar estado" }));
		expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
		await user.click(screen.getByRole("button", { name: "Apagada" }));
		expect(onSaveStatus).not.toHaveBeenCalled();
		await user.click(screen.getByRole("button", { name: "Guardar" }));
		expect(onSaveStatus).toHaveBeenCalledWith(
			"zanjon-centrico",
			"stopped",
			expect.any(Function),
		);
	});

	it("cancels without saving", async () => {
		const user = userEvent.setup();
		const { onSaveStatus } = setup();
		await user.click(screen.getByRole("button", { name: "Actualizar estado" }));
		await user.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(screen.getByRole("button", { name: "Actualizar estado" })).toBeInTheDocument();
		expect(onSaveStatus).not.toHaveBeenCalled();
	});
});
