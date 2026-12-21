import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MarkerDetailDrawer } from "./MarkerDetailDrawer";
import type { MarkerResponse } from "../../../../shared/markers";

const processImageFileMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/media/process-image", () => ({
	processImageFile: processImageFileMock,
	ImageProcessingError: class ImageProcessingError extends Error {},
}));

vi.mock("@/features/markers/components/TurnstileWidget", () => ({
	TurnstileWidget: (props: {
		siteKey: string;
		attemptKey?: number;
		onToken: (token: string) => void;
	}) => (
		<div data-testid="turnstile-widget">
			<button type="button" onClick={() => props.onToken("resolution-token")}>
				Resolver verificación
			</button>
		</div>
	),
}));

const marker: MarkerResponse = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
	type: "calle-inundada",
	status: "active",
	moderationStatus: "approved",
	description: "Agua hasta la vereda, no pasan autos",
	contactPhone: null,
	donationCategories: [],
	lng: -57.7,
	lat: -25.28,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
	images: [],
	isOwner: false,
	followUpPending: false,
	followUpMuted: false,
	lastConfirmedActiveAt: null,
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
	beforeEach(() => {
		vi.clearAllMocks();
		processImageFileMock.mockImplementation(
			async () =>
				new File(["webp-bytes"], "solucion.webp", { type: "image/webp" }),
		);
		Object.defineProperty(URL, "createObjectURL", {
			configurable: true,
			value: vi.fn(() => "blob:resolution-preview"),
		});
		Object.defineProperty(URL, "revokeObjectURL", {
			configurable: true,
			value: vi.fn(() => {}),
		});
	});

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

	it("requires a photo before submitting a hazard resolution", async () => {
		const onSubmitResolution = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer
				marker={marker}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onSubmitResolution={onSubmitResolution}
			/>,
		);
		expect(
			screen.queryByRole("button", { name: "Sigue igual" }),
		).not.toBeInTheDocument();

		await user.click(
			screen.getByRole("button", { name: "Marcar como solucionado" }),
		);
		expect(
			screen.queryByRole("button", { name: "Cómo llegar a Calle inundada" }),
		).not.toBeInTheDocument();
		const sendButton = screen.getByRole("button", {
			name: "Enviar a revisión",
		});
		expect(sendButton).toBeDisabled();

		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "listo.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto de solución");
		expect(sendButton).toBeEnabled();

		await user.click(sendButton);
		expect(onSubmitResolution).toHaveBeenCalledTimes(1);
		expect(onSubmitResolution).toHaveBeenCalledWith(
			marker.id,
			expect.objectContaining({
				name: "solucion.webp",
				type: "image/webp",
			}),
		);
	});

	it("cancels the resolution flow and clears the selected photo", async () => {
		const onResolutionFlowReset = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer
				marker={marker}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onSubmitResolution={vi.fn()}
				onResolutionFlowReset={onResolutionFlowReset}
			/>,
		);

		await user.click(
			screen.getByRole("button", { name: "Marcar como solucionado" }),
		);
		const galleryInput = document.querySelectorAll<HTMLInputElement>(
			'input[type="file"]',
		)[1];
		await user.upload(
			galleryInput,
			new File(["jpeg-bytes"], "listo.jpg", { type: "image/jpeg" }),
		);
		await screen.findByAltText("Foto de solución");

		await user.click(screen.getByRole("button", { name: "Cancelar" }));
		expect(onResolutionFlowReset).toHaveBeenCalled();
		expect(
			screen.getByRole("button", { name: "Marcar como solucionado" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Cómo llegar a Calle inundada" }),
		).toBeInTheDocument();
	});

	it("shows the En revisión badge and hides resolution and delete controls for pending_review markers", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, status: "pending_review" }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onSubmitResolution={vi.fn()}
			/>,
		);
		expect(screen.getByText("En revisión")).toBeInTheDocument();
		expect(screen.getByRole("status")).toHaveTextContent(
			"Se envió una foto de solución · En revisión",
		);
		expect(
			screen.queryByRole("button", { name: "Marcar como solucionado" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Eliminar" }),
		).not.toBeInTheDocument();
	});

	it("shows the Solucionado pill and hides resolution and delete controls for resolved markers", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, status: "resolved" }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onSubmitResolution={vi.fn()}
			/>,
		);
		expect(screen.getByText("Solucionado")).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Marcar como solucionado" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Eliminar" }),
		).not.toBeInTheDocument();
	});

	it("hides the resolution button for donation points", () => {
		render(
			<MarkerDetailDrawer
				marker={{ ...marker, type: "punto-de-donaciones" }}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onSubmitResolution={vi.fn()}
			/>,
		);
		expect(screen.queryByText("Ayuda")).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Marcar como solucionado" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByTestId("marker-donation-categories"),
		).not.toBeInTheDocument();
		expect(
			screen.queryByTestId("marker-contact-phone"),
		).not.toBeInTheDocument();
	});

	it("shows donation categories and Call / WhatsApp links for donation points", () => {
		render(
			<MarkerDetailDrawer
				marker={{
					...marker,
					type: "punto-de-donaciones",
					description: "Lunes a viernes de 9 a 18",
					contactPhone: "+5493718562269",
					donationCategories: ["alimentos", "agua-potable", "otros"],
				}}
				onClose={vi.fn()}
				onDelete={vi.fn()}
			/>,
		);

		const categories = screen.getByTestId("marker-donation-categories");
		expect(categories).toHaveTextContent("Qué se recibe");
		expect(categories).toHaveTextContent("Alimentos");
		expect(categories).toHaveTextContent("Agua potable");
		expect(categories).toHaveTextContent("Otros");

		const phoneCard = screen.getByTestId("marker-contact-phone");
		expect(phoneCard).toHaveTextContent("+54 9 3718 562269");

		const callLink = screen.getByRole("link", {
			name: "Llamar al +54 9 3718 562269",
		});
		expect(callLink).toHaveAttribute("href", "tel:+5493718562269");

		const whatsappLink = screen.getByRole("link", {
			name: "Escribir por WhatsApp al +54 9 3718 562269",
		});
		expect(whatsappLink).toHaveAttribute(
			"href",
			"https://wa.me/5493718562269",
		);
		expect(whatsappLink).toHaveAttribute("target", "_blank");
		expect(whatsappLink).toHaveAttribute("rel", "noreferrer noopener");
	});

	it("shows resolution errors and Turnstile verification inside the resolution flow", async () => {
		const onResolutionHumanToken = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer
				marker={marker}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onSubmitResolution={vi.fn()}
				resolutionError="No se pudo enviar la foto"
				needsResolutionVerification
				onResolutionHumanToken={onResolutionHumanToken}
			/>,
		);
		await user.click(
			screen.getByRole("button", { name: "Marcar como solucionado" }),
		);
		expect(screen.getByRole("alert")).toHaveTextContent(
			"No se pudo enviar la foto",
		);
		expect(screen.getByTestId("turnstile-widget")).toBeInTheDocument();
		await user.click(
			screen.getByRole("button", { name: "Resolver verificación" }),
		);
		expect(onResolutionHumanToken).toHaveBeenCalledWith("resolution-token");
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

	it("renders the hazard follow-up card and wires resolution, still_active, and mute actions", async () => {
		const onRespondFollowUp = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer
				marker={{
					...marker,
					isOwner: true,
					followUpPending: true,
					lastConfirmedActiveAt: "2026-12-15T12:00:00.000Z",
				}}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onSubmitResolution={vi.fn()}
				onRespondFollowUp={onRespondFollowUp}
			/>,
		);

		expect(screen.getByText(/Confirmado activo el/i)).toBeInTheDocument();
		const card = screen.getByTestId("marker-follow-up-card");
		expect(card).toHaveTextContent("¿Ya se solucionó este punto?");

		await user.click(screen.getByRole("button", { name: "Sigue igual" }));
		expect(onRespondFollowUp).toHaveBeenCalledWith(marker.id, "still_active");

		await user.click(
			screen.getByRole("button", { name: "No volver a preguntar" }),
		);
		expect(onRespondFollowUp).toHaveBeenCalledWith(marker.id, "mute");

		await user.click(screen.getByRole("button", { name: "Sí, se solucionó" }));
		expect(
			screen.getByRole("button", { name: "Enviar a revisión" }),
		).toBeInTheDocument();
	});

	it("renders the donation follow-up card and opens delete confirmation on Ya no recibe", async () => {
		const onRespondFollowUp = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer
				marker={{
					...marker,
					type: "punto-de-donaciones",
					isOwner: true,
					followUpPending: true,
				}}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				onRespondFollowUp={onRespondFollowUp}
			/>,
		);

		const card = screen.getByTestId("marker-follow-up-card");
		expect(card).toHaveTextContent("¿Sigue activo este punto de donaciones?");

		await user.click(screen.getByRole("button", { name: "Sí, sigue activo" }));
		expect(onRespondFollowUp).toHaveBeenCalledWith(marker.id, "still_active");

		await user.click(screen.getByRole("button", { name: "Ya no recibe" }));
		expect(
			screen.getByRole("button", { name: "Confirmar eliminación" }),
		).toBeInTheDocument();
	});

	it("shows push opt-in for owners when enabled and triggers callback", async () => {
		const onEnablePush = vi.fn();
		const user = userEvent.setup();
		render(
			<MarkerDetailDrawer
				marker={{
					...marker,
					isOwner: true,
					followUpPending: false,
					followUpMuted: false,
				}}
				onClose={vi.fn()}
				onDelete={vi.fn()}
				showPushFollowUpOptIn
				onEnablePush={onEnablePush}
			/>,
		);

		expect(screen.getByTestId("marker-push-opt-in")).toBeInTheDocument();
		await user.click(screen.getByRole("button", { name: "Activar avisos" }));
		expect(onEnablePush).toHaveBeenCalledTimes(1);
	});
});
