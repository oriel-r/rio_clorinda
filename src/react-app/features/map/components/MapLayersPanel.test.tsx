import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	MAP_LAYER_VISIBILITY_STORAGE_KEY,
	useMapLayerVisibilityStore,
} from "@/features/map/layer-visibility.store";
import { MapLayersPanel } from "./MapLayersPanel";

beforeEach(() => {
	window.localStorage.clear();
	useMapLayerVisibilityStore.getState().resetLayerVisibility();
});

afterEach(() => {
	window.localStorage.clear();
	useMapLayerVisibilityStore.getState().resetLayerVisibility();
});

describe("MapLayersPanel", () => {
	it("opens from the Capas button and lists stations plus every marker type", async () => {
		const user = userEvent.setup();
		render(<MapLayersPanel />);

		await user.click(screen.getByRole("button", { name: "Capas" }));

		expect(
			await screen.findByRole("switch", {
				name: "Estaciones hidrométricas",
			}),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.getByRole("switch", { name: "Calle inundada" }),
		).toHaveAttribute("aria-checked", "true");
		expect(
			screen.getByRole("switch", { name: "Árbol caído" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Poste caído" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Punto de donaciones" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("switch", { name: "Sin especificar" }),
		).toBeInTheDocument();
	});

	it("toggles a marker type and persists the choice", async () => {
		const user = userEvent.setup();
		render(<MapLayersPanel />);

		await user.click(screen.getByRole("button", { name: "Capas" }));
		const calleSwitch = await screen.findByRole("switch", {
			name: "Calle inundada",
		});
		await user.click(calleSwitch);

		expect(calleSwitch).toHaveAttribute("aria-checked", "false");
		expect(
			useMapLayerVisibilityStore.getState().markerTypes[
				"calle-inundada"
			],
		).toBe(false);

		const raw = window.localStorage.getItem(
			MAP_LAYER_VISIBILITY_STORAGE_KEY,
		);
		expect(raw).toBeTruthy();
		const persisted = JSON.parse(raw ?? "{}") as {
			state: { markerTypes: Record<string, boolean> };
		};
		expect(persisted.state.markerTypes["calle-inundada"]).toBe(false);
	});

	it("toggles hydrometry stations from the panel", async () => {
		const user = userEvent.setup();
		render(<MapLayersPanel />);

		await user.click(screen.getByRole("button", { name: "Capas" }));
		const stationsSwitch = await screen.findByRole("switch", {
			name: "Estaciones hidrométricas",
		});
		await user.click(stationsSwitch);

		expect(stationsSwitch).toHaveAttribute("aria-checked", "false");
		expect(
			useMapLayerVisibilityStore.getState().hydrometryStations,
		).toBe(false);
	});

	it("announces hidden layers on the button and resets from the panel", async () => {
		useMapLayerVisibilityStore
			.getState()
			.setMarkerTypeVisible("poste-caido", false);
		const user = userEvent.setup();
		render(<MapLayersPanel />);

		const trigger = screen.getByRole("button", {
			name: /Capas \(1 oculta\)/,
		});
		await user.click(trigger);

		const resetButton = await screen.findByRole("button", {
			name: "Restablecer",
		});
		await user.click(resetButton);

		await waitFor(() => {
			expect(
				useMapLayerVisibilityStore.getState().markerTypes[
					"poste-caido"
				],
			).toBe(true);
		});
		expect(
			screen.queryByRole("button", { name: "Restablecer" }),
		).not.toBeInTheDocument();
	});
});
