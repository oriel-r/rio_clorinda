import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	STATION_CATALOG,
	type HydrometryStationSnapshot,
} from "../../../../shared/api";
import { StationDetailDrawer } from "./StationDetailDrawer";

function buildStation(
	stationId: string,
	overrides: Partial<HydrometryStationSnapshot> = {},
): HydrometryStationSnapshot {
	const entry = STATION_CATALOG.find((s) => s.id === stationId);
	if (!entry) {
		throw new Error(`Unknown catalog station ${stationId}`);
	}
	return {
		id: entry.id,
		name: entry.name,
		river: entry.river,
		country: entry.country,
		agency: entry.agency,
		role: entry.role,
		coordinates: [...entry.coordinates],
		scaleSystem: entry.scaleSystem,
		isProxied: entry.isProxied,
		proxySourceStationId: entry.proxySourceStationId,
		proxyNote: entry.proxyNote,
		reading: null,
		syncStatus: "pending",
		lastError: null,
		...overrides,
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("StationDetailDrawer directions", () => {
	it("offers directions to the station coordinates", async () => {
		const open = vi
			.spyOn(window, "open")
			.mockImplementation(() => ({} as Window));
		const station = buildStation("ina-puerto-pilcomayo-pna");
		const user = userEvent.setup();
		render(<StationDetailDrawer station={station} onClose={vi.fn()} />);

		const button = screen.getByRole("button", {
			name: `Cómo llegar a ${station.name}`,
		});
		await user.click(button);

		const destination = `${station.coordinates[1].toFixed(6)},${station.coordinates[0].toFixed(6)}`;
		await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
		expect(open).toHaveBeenCalledWith(
			`https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=driving`,
			"_blank",
		);
	});

	it("offers directions in compact mode too", () => {
		const station = buildStation("ina-puerto-pilcomayo-pna");
		render(
			<StationDetailDrawer station={station} onClose={vi.fn()} compact />,
		);

		expect(
			screen.getByRole("button", {
				name: `Cómo llegar a ${station.name}`,
			}),
		).toBeInTheDocument();
	});

	it("does not expose raw technical sync errors in the detail drawer", () => {
		const rawError =
			"PNA request failed for port 490: Request timed out after 10000ms: https://contenidosweb.prefecturanaval.gob.ar/alturas/";
		const station = buildStation("ina-puerto-pilcomayo-pna", {
			syncStatus: "stale",
			lastError: rawError,
		});
		const { unmount } = render(
			<StationDetailDrawer station={station} onClose={vi.fn()} compact />,
		);

		expect(screen.queryByText(rawError)).not.toBeInTheDocument();
		expect(
			screen.queryByText(/Request timed out after 10000ms/),
		).not.toBeInTheDocument();
		unmount();

		render(<StationDetailDrawer station={station} onClose={vi.fn()} />);
		expect(screen.queryByText(rawError)).not.toBeInTheDocument();
	});
});
