import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DirectionsButton } from "./DirectionsButton";
import { UserLocationError } from "../user-location";

const DESTINATION = { lat: -25.28, lng: -57.7 };
const DESTINATION_URL =
	"https://www.google.com/maps/dir/?api=1&destination=-25.280000,-57.700000&travelmode=driving";

function stubWindowOpen(returnValue: Window | null) {
	return vi
		.spyOn(window, "open")
		.mockImplementation(() => returnValue as Window);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("DirectionsButton", () => {
	it("opens Google Maps from the current position to the destination", async () => {
		const open = stubWindowOpen({} as Window);
		const user = userEvent.setup();
		render(
			<DirectionsButton
				destination={DESTINATION}
				destinationLabel="Calle inundada"
				getOrigin={() => Promise.resolve({ lat: -25.29, lng: -57.71 })}
			/>,
		);

		await user.click(
			screen.getByRole("button", { name: "Cómo llegar a Calle inundada" }),
		);

		await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
		expect(open).toHaveBeenCalledWith(
			"https://www.google.com/maps/dir/?api=1&origin=-25.290000,-57.710000&destination=-25.280000,-57.700000&travelmode=driving",
			"_blank",
		);
	});

	it("opens Google Maps without origin when the position cannot be obtained", async () => {
		const open = stubWindowOpen({} as Window);
		const user = userEvent.setup();
		render(
			<DirectionsButton
				destination={DESTINATION}
				destinationLabel="Calle inundada"
				getOrigin={() =>
					Promise.reject(
						new UserLocationError(
							"permission-denied",
							"Permiso de ubicación denegado.",
						),
					)
				}
			/>,
		);

		await user.click(
			screen.getByRole("button", { name: "Cómo llegar a Calle inundada" }),
		);

		await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
		expect(open).toHaveBeenCalledWith(DESTINATION_URL, "_blank");
		expect(
			screen.queryByRole("alert"),
		).not.toBeInTheDocument();
	});

	it("disables itself while locating and ignores extra clicks", async () => {
		const open = stubWindowOpen({} as Window);
		let resolveOrigin: (position: typeof DESTINATION) => void = () => {};
		const pendingOrigin = new Promise<typeof DESTINATION>((resolve) => {
			resolveOrigin = resolve;
		});
		const user = userEvent.setup();
		render(
			<DirectionsButton
				destination={DESTINATION}
				destinationLabel="Calle inundada"
				getOrigin={() => pendingOrigin}
			/>,
		);
		const button = screen.getByRole("button", {
			name: "Cómo llegar a Calle inundada",
		});

		await user.click(button);
		expect(button).toBeDisabled();
		expect(button).toHaveTextContent("Obteniendo tu ubicación…");

		resolveOrigin({ lat: -25.29, lng: -57.71 });
		await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(button).not.toBeDisabled());
		expect(button).toHaveTextContent("Cómo llegar");
	});

	it("opens without origin when the current position is invalid", async () => {
		const open = stubWindowOpen({} as Window);
		const user = userEvent.setup();
		render(
			<DirectionsButton
				destination={DESTINATION}
				destinationLabel="Calle inundada"
				getOrigin={() => Promise.resolve({ lat: Number.NaN, lng: -57.71 })}
			/>,
		);

		await user.click(
			screen.getByRole("button", { name: "Cómo llegar a Calle inundada" }),
		);

		await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
		expect(open).toHaveBeenCalledWith(DESTINATION_URL, "_blank");
	});
});
