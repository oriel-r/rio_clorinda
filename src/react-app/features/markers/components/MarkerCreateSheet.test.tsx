import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MarkerCreateSheet, type MarkerCreateSheetProps } from "./MarkerCreateSheet";
import { useDesktopSidebarStore } from "@/stores/desktop-sidebar.store";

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
		isSaving: false,
		saveError: null,
		compact: true,
		onSelectType: vi.fn(),
		onBackToTypePicker: vi.fn(),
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

	it("allows attempting save without a position so the overlay can explain it", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet({
			draft: { type: "calle-inundada", position: null, positionSource: null },
		});
		expect(
			screen.queryByText("Tocá el mapa para ubicar el punto"),
		).not.toBeInTheDocument();
		const save = screen.getByRole("button", { name: "Guardar punto" });
		expect(save).toBeEnabled();
		await user.click(save);
		expect(props.onSave).toHaveBeenCalledWith({
			description: "",
			photos: [],
		});
	});

	it("hides photo controls and saves donation points with normalized phone and categories", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet({
			draft: {
				type: "punto-de-donaciones",
				position: { lng: -57.71, lat: -25.29 },
				positionSource: "gps",
			},
		});
		expect(
			screen.queryByRole("button", { name: "Tomar foto" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Elegir de la galería" }),
		).not.toBeInTheDocument();
		expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0);

		const phoneInput = screen.getByLabelText(/Teléfono de contacto/);
		expect(phoneInput).toHaveAttribute("aria-invalid", "false");
		await user.type(phoneInput, "03718 15-562269");
		await user.click(screen.getByLabelText("Alimentos"));
		await user.click(screen.getByLabelText("Agua potable"));

		const textarea = screen.getByLabelText(/Descripción breve/);
		expect(textarea).toHaveAttribute(
			"placeholder",
			"Ej.: horarios, dirección o detalles",
		);
		await user.type(textarea, "Ropa de 9 a 18");
		expect(screen.getByText("14/140")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).toHaveBeenCalledWith({
			description: "Ropa de 9 a 18",
			photos: [],
			contactPhone: "+5493718562269",
			donationCategories: ["alimentos", "agua-potable"],
		});
	});

	it("validates required phone and categories on submit and routes focus", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet({
			draft: {
				type: "punto-de-donaciones",
				position: { lng: -57.71, lat: -25.29 },
				positionSource: "gps",
			},
		});
		const phoneInput = screen.getByLabelText(/Teléfono de contacto/);
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).not.toHaveBeenCalled();
		expect(phoneInput).toHaveFocus();
		expect(phoneInput).toHaveAttribute("aria-invalid", "true");
		expect(
			screen.getByText("Ingresá un teléfono de contacto."),
		).toBeInTheDocument();
		expect(
			screen.getByText("Elegí al menos una categoría."),
		).toBeInTheDocument();

		await user.type(phoneInput, "3718 562269");
		expect(phoneInput).toHaveAttribute("aria-invalid", "false");
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Alimentos")).toHaveFocus();
	});

	it("shows invalid phone feedback after blur and clears it once fixed", async () => {
		const user = userEvent.setup();
		renderSheet({
			draft: {
				type: "punto-de-donaciones",
				position: { lng: -57.71, lat: -25.29 },
				positionSource: "gps",
			},
		});
		const phoneInput = screen.getByLabelText(/Teléfono de contacto/);
		await user.type(phoneInput, "1234");
		expect(
			screen.queryByText(/teléfono válido con código de área/i),
		).not.toBeInTheDocument();

		await user.tab();
		expect(phoneInput).toHaveAttribute("aria-invalid", "true");
		expect(
			screen.getByText(/teléfono válido con código de área/i),
		).toBeInTheDocument();

		await user.clear(phoneInput);
		await user.type(phoneInput, "+595 981 123456");
		expect(phoneInput).toHaveAttribute("aria-invalid", "false");
		expect(
			screen.queryByText(/teléfono válido con código de área/i),
		).not.toBeInTheDocument();
	});

	it("does not leak photos or donation fields when switching marker types", async () => {
		const user = userEvent.setup();
		const { props, rerender } = renderSheet({
			draft: {
				type: "calle-inundada",
				position: { lng: -57.71, lat: -25.29 },
				positionSource: "gps",
			},
		});
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "calle.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto agregada al marcador");

		rerender(
			<MarkerCreateSheet
				{...props}
				draft={{
					type: "punto-de-donaciones",
					position: { lng: -57.71, lat: -25.29 },
					positionSource: "gps",
				}}
			/>,
		);
		await user.type(
			screen.getByLabelText(/Teléfono de contacto/),
			"3718 562269",
		);
		await user.click(screen.getByLabelText("Medicamentos"));
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).toHaveBeenLastCalledWith({
			description: "",
			photos: [],
			contactPhone: "+543718562269",
			donationCategories: ["medicamentos"],
		});

		rerender(
			<MarkerCreateSheet
				{...props}
				draft={{
					type: "arbol-caido",
					position: { lng: -57.71, lat: -25.29 },
					positionSource: "gps",
				}}
			/>,
		);
		await user.click(screen.getByRole("button", { name: "Guardar punto" }));
		expect(props.onSave).toHaveBeenLastCalledWith({
			description: "",
			photos: [expect.objectContaining({ type: "image/webp", name: "foto.webp" })],
		});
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
		expect(props.onSave).toHaveBeenCalledWith({
			description: "",
			photos: [],
		});
	});

	it("does not render location retry controls inside the sheet", () => {
		renderSheet({
			draft: { type: "poste-caido", position: null, positionSource: null },
		});
		expect(
			screen.queryByRole("button", { name: "Usar mi ubicación" }),
		).not.toBeInTheDocument();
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

	it("keeps type selection as the first step before showing photo and description fields", () => {
		renderSheet();
		expect(
			screen.getByRole("heading", { name: "¿Qué querés marcar?" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Tomar foto" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Elegir de la galería" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByLabelText(/Descripción breve/),
		).not.toBeInTheDocument();
	});

	it("shows the photo actions before the description in the details step", () => {
		renderSheet({ draft: DRAFT_WITH_POSITION });
		const cameraButton = screen.getByRole("button", { name: "Tomar foto" });
		const galleryButton = screen.getByRole("button", {
			name: "Elegir de la galería",
		});
		const description = screen.getByLabelText(/Descripción breve/);

		expect(
			cameraButton.compareDocumentPosition(description) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			galleryButton.compareDocumentPosition(description) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		const photoCounter = screen.getByText(`0/3`);
		expect(
			photoCounter.compareDocumentPosition(cameraButton) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("offers direct camera capture and gallery selection inputs", () => {
		renderSheet({ draft: DRAFT_WITH_POSITION });
		const [cameraInput, galleryInput] = Array.from(
			document.querySelectorAll<HTMLInputElement>('input[type="file"]'),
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
		const { props } = renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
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
		expect(props.onSave).toHaveBeenCalledWith({
			description: "",
			photos: [expect.objectContaining({ type: "image/webp", name: "foto.webp" })],
		});
	});

	it("compacts photo thumbnails and photo actions once photos are added", async () => {
		const user = userEvent.setup();
		renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		const files = Array.from({ length: 3 }, (_, index) =>
			new File([`jpeg-${index}`], `foto-${index}.jpg`, {
				type: "image/jpeg",
			}),
		);

		expect(screen.getByText("Usá la cámara")).toBeInTheDocument();
		expect(screen.getByText("Hasta 3 fotos")).toBeInTheDocument();
		const cameraButton = screen.getByRole("button", { name: "Tomar foto" });
		const galleryButton = screen.getByRole("button", {
			name: "Elegir de la galería",
		});
		expect(cameraButton).toHaveClass("aspect-square");
		expect(galleryButton).toHaveClass("aspect-square");
		expect(cameraButton.parentElement).toHaveClass("gap-4");
		expect(cameraButton.parentElement).not.toHaveClass("max-w-[17.5rem]");

		await user.upload(galleryInput, files);
		const thumbnails = await screen.findAllByAltText(
			"Foto agregada al marcador",
		);

		expect(thumbnails).toHaveLength(3);
		expect(screen.queryByText("Usá la cámara")).not.toBeInTheDocument();
		expect(screen.queryByText("Hasta 3 fotos")).not.toBeInTheDocument();
		expect(cameraButton).not.toHaveClass("aspect-square");
		expect(cameraButton).toHaveClass("min-h-16");
		expect(galleryButton).not.toHaveClass("aspect-square");
		expect(thumbnails[0]).toHaveClass("size-10");
		expect(thumbnails[0].closest("ul")).toHaveClass(
			"flex",
			"items-center",
		);
	});

	it("aligns and compacts the details header icon with the type label", () => {
		renderSheet({ draft: DRAFT_WITH_POSITION });
		const header = screen
			.getByRole("heading", { name: "Calle inundada" })
			.closest('[data-slot="drawer-header"]');
		const icon = header?.querySelector("span");

		expect(header).toHaveClass("items-center");
		expect(header).not.toHaveClass("items-start");
		expect(icon).toHaveClass("size-8");
		expect(icon?.querySelector("svg")).toHaveClass("size-5");
	});

	it("removes an added photo before saving", async () => {
		const user = userEvent.setup();
		renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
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
		renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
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
		renderSheet({ draft: DRAFT_WITH_POSITION });
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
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

	it("keeps the map clear and interactive with the same fixed height on both steps", () => {
		const { props, rerender } = renderSheet();
		const pickerDialog = screen.getByRole("dialog");
		const sheetHeight = pickerDialog.style.height;

		expect(
			document.querySelector('[data-slot="drawer-overlay"]'),
		).not.toBeInTheDocument();
		expect(
			pickerDialog.closest('[data-slot="drawer-viewport"]'),
		).toHaveAttribute("data-modal", "false");
		expect(pickerDialog).toHaveAttribute("data-swipe-direction", "down");
		expect(sheetHeight).not.toBe("");
		expect(pickerDialog.getAttribute("style") ?? "").not.toContain(
			"mobile-drawer-height",
		);
		expect(
			document.querySelector('[data-slot="drawer-swipe-handle"]'),
		).toBeInTheDocument();

		rerender(<MarkerCreateSheet {...props} draft={DRAFT_WITH_POSITION} />);
		expect(screen.getByRole("dialog").style.height).toBe(sheetHeight);
	});

	it("renders as a full-height left-docked non-modal drawer on desktop with in-place handoff and slide modes", () => {
		useDesktopSidebarStore.setState({ activeSection: "levels" });
		const { rerender, props } = renderSheet({ compact: false });
		const dialog = screen.getByRole("dialog");

		expect(dialog).toHaveAttribute("data-swipe-direction", "left");
		expect(
			dialog.closest('[data-slot="drawer-viewport"]'),
		).toHaveAttribute("data-modal", "false");
		expect(dialog.style.left).toBe("var(--desktop-rail-width, 4.5rem)");
		expect(dialog.style.height).toBe("100dvh");
		expect(
			document.querySelector('[data-step]'),
		).toHaveAttribute("data-handoff", "in-place");
		expect(
			document.querySelector('[data-slot="drawer-swipe-handle"]'),
		).not.toBeInTheDocument();

		useDesktopSidebarStore.setState({ activeSection: null });
		rerender(<MarkerCreateSheet {...props} compact={false} />);
		expect(
			document.querySelector('[data-step]'),
		).toHaveAttribute("data-handoff", "slide");
		useDesktopSidebarStore.getState().reset();
	});

	it("slides between the type picker and the details step", async () => {
		const user = userEvent.setup();
		const { props, rerender } = renderSheet();
		const stepWrapper = () => document.querySelector("[data-step]");
		const typePanel = () =>
			document.querySelector('[data-step-panel="type"]');
		const detailsPanel = () =>
			document.querySelector('[data-step-panel="details"]');

		expect(stepWrapper()).toHaveAttribute("data-step", "type");
		expect(typePanel()).toHaveClass("translate-x-0");
		expect(detailsPanel()).toHaveClass(
			"pointer-events-none",
			"translate-x-full",
		);
		expect(detailsPanel()).toHaveAttribute("aria-hidden", "true");

		rerender(<MarkerCreateSheet {...props} draft={DRAFT_WITH_POSITION} />);
		expect(stepWrapper()).toHaveAttribute("data-step", "details");
		expect(detailsPanel()).toHaveClass("translate-x-0");
		expect(detailsPanel()).not.toHaveAttribute("aria-hidden", "true");
		expect(typePanel()).toHaveClass(
			"pointer-events-none",
			"-translate-x-full",
		);
		expect(typePanel()).toHaveAttribute("aria-hidden", "true");

		await user.click(screen.getByRole("button", { name: "Cambiar" }));
		expect(props.onBackToTypePicker).toHaveBeenCalledTimes(1);

		rerender(<MarkerCreateSheet {...props} draft={null} />);
		expect(stepWrapper()).toHaveAttribute("data-step", "type");
		expect(typePanel()).toHaveClass("translate-x-0");
		expect(detailsPanel()).toHaveClass(
			"pointer-events-none",
			"translate-x-full",
		);
	});

	it("cancels placement when closing the drawer", async () => {
		const user = userEvent.setup();
		const { props } = renderSheet({ draft: DRAFT_WITH_POSITION });

		await user.click(screen.getByRole("button", { name: "Cerrar" }));

		expect(props.onCancel).toHaveBeenCalledTimes(1);
	});

	it("clears photos when the sheet is closed and reopened", async () => {
		const user = userEvent.setup();
		const { props, rerender } = renderSheet({
			draft: DRAFT_WITH_POSITION,
		});
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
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
