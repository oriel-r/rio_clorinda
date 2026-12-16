import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MarkerCreateSheet, type MarkerCreateSheetProps } from "./MarkerCreateSheet";

const processImageFileMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/media/process-image", () => ({
	processImageFile: processImageFileMock,
	ImageProcessingError: class ImageProcessingError extends Error {},
}));

let objectUrlCounter = 0;

beforeEach(() => {
	processImageFileMock.mockReset();
	processImageFileMock.mockImplementation(
		async () =>
			new File(["webp-bytes"], "foto.webp", { type: "image/webp" }),
	);
	Object.defineProperty(URL, "createObjectURL", {
		configurable: true,
		value: vi.fn(() => `blob:preview-${++objectUrlCounter}`),
	});
	Object.defineProperty(URL, "revokeObjectURL", {
		configurable: true,
		value: vi.fn(() => {}),
	});
});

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

	it("shows the human verification block and disables save and edits while it is pending", () => {
		renderSheet({
			draft: {
				type: "calle-inundada",
				position: { lng: -57.7, lat: -25.28 },
				positionSource: "map",
			},
			needsHumanVerification: true,
			onHumanToken: vi.fn(),
		});
		expect(
			screen.getByText("Verificá que sos una persona para continuar."),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: /Verificá para continuar/ }),
		).toBeDisabled();
		expect(screen.getByLabelText(/Descripción breve/)).toBeDisabled();
		expect(
			screen.getByRole("button", { name: "Tomar foto" }),
		).toBeDisabled();
		expect(
			screen.getByRole("button", { name: "Elegir de la galería" }),
		).toBeDisabled();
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
		expect(props.onSave).toHaveBeenCalledWith("Ropa de 9 a 18", []);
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
		expect(props.onSave).toHaveBeenCalledWith("", []);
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

	const DRAFT_WITH_POSITION = {
		type: "calle-inundada" as const,
		position: { lng: -57.71, lat: -25.29 },
		positionSource: "gps" as const,
	};

	it("offers direct camera capture and gallery selection inputs", () => {
		const { container } = renderSheet({ draft: DRAFT_WITH_POSITION });
		const [cameraInput, galleryInput] = Array.from(
			container.querySelectorAll<HTMLInputElement>('input[type="file"]'),
		);

		expect(screen.getByRole("button", { name: "Tomar foto" })).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Elegir de la galería" }),
		).toBeInTheDocument();
		expect(cameraInput).toHaveAttribute("capture", "environment");
		expect(cameraInput).toHaveAttribute("accept", "image/*");
		expect(cameraInput.multiple).toBe(false);
		expect(galleryInput).toHaveAttribute("accept", "image/*");
		expect(galleryInput.multiple).toBe(true);
		expect(galleryInput.hasAttribute("capture")).toBe(false);
	});

	it("processes a gallery photo and passes the processed file on save", async () => {
		const user = userEvent.setup();
		const { container, props } = renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = container.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];

		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "calle.jpg", { type: "image/jpeg" }),
		);

		expect(
			await screen.findByAltText("Foto agregada al marcador"),
		).toBeInTheDocument();
		expect(processImageFileMock).toHaveBeenCalledTimes(1);

		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).toHaveBeenCalledWith(
			"",
			[expect.objectContaining({ type: "image/webp", name: "foto.webp" })],
		);
	});

	it("removes an added photo before saving", async () => {
		const user = userEvent.setup();
		const { container } = renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = container.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];

		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "calle.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto agregada al marcador");

		await user.click(screen.getByRole("button", { name: "Quitar foto" }));
		expect(
			screen.queryByAltText("Foto agregada al marcador"),
		).not.toBeInTheDocument();
	});

	it("caps the total photos at three across selections", async () => {
		const user = userEvent.setup();
		const { container } = renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = container.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		const files = Array.from({ length: 4 }, (_, index) =>
			new File([`jpeg-${index}`], `foto-${index}.jpg`, {
				type: "image/jpeg",
			}),
		);

		await user.upload(galleryInput, files);

		expect(
			await screen.findAllByAltText("Foto agregada al marcador"),
		).toHaveLength(3);
		expect(screen.getByRole("alert")).toHaveTextContent(
			"Solo se pueden agregar 3 fotos más",
		);
		expect(
			screen.getByRole("button", { name: "Elegir de la galería" }),
		).toBeDisabled();
		expect(
			screen.getByRole("button", { name: "Tomar foto" }),
		).toBeDisabled();
	});

	it("blocks saving while a photo could not be processed", async () => {
		processImageFileMock.mockRejectedValueOnce(new Error("boom"));
		const user = userEvent.setup();
		const { container } = renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = container.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];

		await user.upload(
			galleryInput,
			new File(["heic-bytes"], "foto.heic", { type: "image/heic" }),
		);

		expect(
			await screen.findByText(
				"No se pudo procesar la imagen. Probá con otra foto.",
			),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Guardar punto" }),
		).toBeDisabled();
	});

	it("clears photos when the sheet is closed and reopened", async () => {
		const user = userEvent.setup();
		const { container, props, rerender } = renderSheet({
			draft: DRAFT_WITH_POSITION,
		});
		const galleryInput = container.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];

		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "calle.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto agregada al marcador");

		rerender(<MarkerCreateSheet {...props} isPlacing={false} />);
		rerender(<MarkerCreateSheet {...props} isPlacing={true} />);

		expect(
			screen.queryByAltText("Foto agregada al marcador"),
		).not.toBeInTheDocument();
	});
});
