import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MarkerCreateSheet, type MarkerCreateSheetProps } from "./MarkerCreateSheet";

function renderSheet(overrides: Partial<MarkerCreateSheetProps> = {}) {
	const props: MarkerCreateSheetProps = {
		isPlacing: true,
		draft: null,
		isLocatingUserLocation: false,
		locationError: null,
		isSaving: false,
		saveError: null,
		compact: true,
		onSelectType: vi.fn(),
		onBackToTypePicker: vi.fn(),
		onLocateAgain: vi.fn(),
		onCancel: vi.fn(),
		onSave: vi.fn(),
		...overrides,
	};
	return { props, ...render(<MarkerCreateSheet {...props} />) };
}

describe("MarkerCreateSheet", () => {
	it("renders nothing when not placing", () => {
		renderSheet({ isPlacing: false });
		expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
	});

	it("shows the four creatable types grouped with icon and label", () => {
		renderSheet();
		expect(
			screen.getByRole("heading", { name: "¿Qué querés marcar?" }),
		).toBeInTheDocument();
		for (const name of [
			/Calle inundada/,
			/Árbol caído/,
			/Poste caído/,
			/Punto de donaciones/,
		]) {
			expect(screen.getByRole("radio", { name })).toBeInTheDocument();
		}
		expect(screen.getByText("Peligros")).toBeInTheDocument();
		expect(screen.getByText("Ayuda")).toBeInTheDocument();
		expect(
			screen.queryByRole("radio", { name: /Sin especificar/ }),
		).not.toBeInTheDocument();
	});

	it("selecting a type reports it without saving", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet();
		await user.click(screen.getByRole("radio", { name: /Punto de donaciones/ }));
		expect(props.onSelectType).toHaveBeenCalledWith("punto-de-donaciones");
		expect(props.onSave).not.toHaveBeenCalled();
	});

	it("disables save until there is a position", () => {
		renderSheet({
			draft: { type: "calle-inundada", position: null, positionSource: null },
			isLocatingUserLocation: true,
		});
		expect(screen.getByRole("status")).toHaveTextContent(
			"Obteniendo tu ubicación…",
		);
		expect(
			screen.getByRole("button", { name: "Guardar punto" }),
		).toBeDisabled();
	});

	it("saves with the trimmed slot for an optional description", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet({
			draft: {
				type: "punto-de-donaciones",
				position: { lng: -57.71, lat: -25.29 },
				positionSource: "gps",
			},
		});
		const textarea = screen.getByLabelText(/Descripción breve/);
		expect(textarea).toHaveAttribute(
			"placeholder",
			"Ej.: reciben ropa y alimentos de 9 a 18 h",
		);
		await user.type(textarea, "Ropa de 9 a 18");
		expect(screen.getByText("14/140")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).toHaveBeenCalledWith("Ropa de 9 a 18");
	});

	it("allows saving without writing a description", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet({
			draft: {
				type: "arbol-caido",
				position: { lng: -57.71, lat: -25.29 },
				positionSource: "map",
			},
		});
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).toHaveBeenCalledWith("");
	});

	it("offers locating again when the location failed", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet({
			draft: { type: "poste-caido", position: null, positionSource: null },
			locationError: "Permiso de ubicación denegado.",
		});
		expect(screen.getByRole("alert")).toHaveTextContent(
			"Permiso de ubicación denegado.",
		);
		await user.click(
			screen.getByRole("button", { name: "Usar mi ubicación" }),
		);
		expect(props.onLocateAgain).toHaveBeenCalledTimes(1);
	});

	it("shows save errors without losing the draft controls", () => {
		renderSheet({
			draft: {
				type: "calle-inundada",
				position: { lng: -57.71, lat: -25.29 },
				positionSource: "gps",
			},
			saveError: "Sin conexión",
		});
		expect(screen.getByRole("alert")).toHaveTextContent("Sin conexión");
		expect(
			screen.getByRole("button", { name: "Guardar punto" }),
		).toBeEnabled();
	});
});
