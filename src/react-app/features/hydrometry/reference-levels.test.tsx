import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
	STATION_CATALOG,
	type HydrometryReferenceLevel,
	type HydrometryStationSnapshot,
} from "../../../shared/api";
import { RiverLevelsPanel } from "./components/RiverLevelsPanel";
import { StationDetailDrawer } from "./components/StationDetailDrawer";

const REFERENCE_LEVELS: HydrometryReferenceLevel[] = [
	{
		id: "puerto-pilcomayo-pna-1983",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "1983",
		levelMeters: 9.22,
		peakObservedAt: "1983-05-30T15:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
	{
		id: "puerto-pilcomayo-pna-1992",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "1992",
		levelMeters: 8.8,
		peakObservedAt: "1992-06-06T15:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
	{
		id: "puerto-pilcomayo-pna-2014",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "2014",
		levelMeters: 7.85,
		peakObservedAt: "2014-07-12T07:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
	{
		id: "puerto-pilcomayo-pna-2019",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "2019",
		levelMeters: 8.03,
		peakObservedAt: "2019-05-29T03:00:00.000Z",
		source: "INA Alerta5 serie 55 (PNA)",
	},
];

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

function buildPnaStation(levelMeters: number | null): HydrometryStationSnapshot {
	return buildStation("ina-puerto-pilcomayo-pna", {
		syncStatus: levelMeters === null ? "pending" : "ok",
		reading:
			levelMeters === null
				? null
				: {
						levelMeters,
						rawValue: levelMeters,
						rawUnit: "m",
						dailyDeltaMeters: 0,
						floodStatus: "normal",
						alertMarginMeters: levelMeters - 5.35,
						alertLevelMeters: 5.35,
						evacuationLevelMeters: 6.0,
						lowWaterLevelMeters: 1.4,
						observedAt: "2026-12-13T12:00:00.000Z",
						fetchedAt: "2026-12-13T18:00:00.000Z",
						timePrecision: "instant",
					},
	});
}

function renderPanel(levelMeters: number | null) {
	return render(
		<RiverLevelsPanel
			upstreamTrends={[]}
			referenceLevels={REFERENCE_LEVELS}
			stations={[
				buildPnaStation(levelMeters),
				buildStation("ina-mision-la-paz"),
			]}
			isLoading={false}
			isError={false}
			errorMessage={null}
			lastSuccessfulSyncAt={null}
			onSelectStation={vi.fn()}
		/>,
	);
}

describe("RiverLevelsPanel reference comparator", () => {
	it("preselects 1983 and compares against the Puerto Pilcomayo PNA reading", async () => {
		const user = userEvent.setup();
		renderPanel(8.1);

		expect(screen.getByTestId("reference-chip-1983")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"9.22 m · may 1983",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"Faltan 1.12 m",
		);

		await user.click(screen.getByTestId("reference-chip-2014"));
		expect(screen.getByTestId("reference-chip-2014")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"7.85 m · jul 2014",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"Superado por 0.25 m",
		);
	});

	it("never renders the comparator on the Pilcomayo river tab", async () => {
		const user = userEvent.setup();
		renderPanel(8.1);

		await user.click(screen.getByRole("tab", { name: "Río Pilcomayo" }));

		expect(screen.queryByTestId("reference-comparator")).not.toBeInTheDocument();
	});

	it("shows Actual S/D without inventing a delta when the PNA reading is missing", () => {
		renderPanel(null);

		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"Actual S/D",
		);
		expect(screen.getByTestId("reference-comparison")).not.toHaveTextContent(
			"Faltan",
		);
	});
});

describe("StationDetailDrawer historical floods", () => {
	it("lists signed deltas per mark only for the PNA station", () => {
		render(
			<StationDetailDrawer
				station={buildPnaStation(8.1)}
				referenceLevels={REFERENCE_LEVELS}
				onClose={vi.fn()}
			/>,
		);

		expect(screen.getByText("Crecidas históricas")).toBeInTheDocument();
		for (const delta of ["-1.12 m", "-0.70 m", "+0.25 m", "+0.07 m"]) {
			expect(screen.getByText(delta)).toBeInTheDocument();
		}
	});

	it("omits historical floods for other stations sharing the same port", () => {
		render(
			<StationDetailDrawer
				station={buildStation("ina-puerto-pilcomayo-sat")}
				referenceLevels={REFERENCE_LEVELS}
				onClose={vi.fn()}
			/>,
		);

		expect(screen.queryByText("Crecidas históricas")).not.toBeInTheDocument();
	});
});
