import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
	STATION_CATALOG,
	type HydrometryQualityWarning,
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
	{
		id: "puerto-pilcomayo-pna-defensa",
		stationId: "ina-puerto-pilcomayo-pna",
		label: "Altura de la defensa",
		levelMeters: 10.4,
		peakObservedAt: null,
		source: "Defensa costera de Clorinda (escala PNA)",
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

function buildPnaStation(
	levelMeters: number | null,
	dailyDeltaMeters = 0,
	deltaPeriodHours: number | null = 24,
	qualityWarning: HydrometryQualityWarning | null = null,
): HydrometryStationSnapshot {
	return buildStation("ina-puerto-pilcomayo-pna", {
		syncStatus: levelMeters === null ? "pending" : "ok",
		reading:
			levelMeters === null
				? null
				: {
						levelMeters,
						rawValue: levelMeters,
						rawUnit: "m",
						dailyDeltaMeters,
						deltaPeriodHours,
						qualityWarning,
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

function buildSatStation(
	levelMeters: number,
	qualityWarning: HydrometryQualityWarning | null = null,
): HydrometryStationSnapshot {
	return buildStation("ina-puerto-pilcomayo-sat", {
		syncStatus: "ok",
		reading: {
			levelMeters,
			rawValue: levelMeters,
			rawUnit: "m",
			dailyDeltaMeters: 0.1,
			qualityWarning,
			floodStatus: "alert",
			alertMarginMeters: levelMeters - 7.11,
			alertLevelMeters: 7.11,
			evacuationLevelMeters: 7.76,
			lowWaterLevelMeters: 4.16,
			observedAt: "2026-12-13T15:00:00.000Z",
			fetchedAt: "2026-12-13T18:00:00.000Z",
			timePrecision: "instant",
		},
	});
}

function renderPanelWithStations(stations: HydrometryStationSnapshot[]) {
	return render(
		<RiverLevelsPanel
			upstreamTrends={[]}
			referenceLevels={REFERENCE_LEVELS}
			stations={stations}
			isLoading={false}
			isError={false}
			errorMessage={null}
			lastSuccessfulSyncAt={null}
			onSelectStation={vi.fn()}
		/>,
	);
}

function renderPanel(
	levelMeters: number | null,
	dailyDeltaMeters = 0,
	deltaPeriodHours: number | null = 24,
) {
	return renderPanelWithStations([
		buildPnaStation(levelMeters, dailyDeltaMeters, deltaPeriodHours),
		buildStation("ina-mision-la-paz"),
	]);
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
			"1983 · 9.22 m",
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
			"2014 · 7.85 m",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"Superado por 0.25 m",
		);

		await user.click(screen.getByTestId("reference-chip-Altura de la defensa"));
		expect(
			screen.getByTestId("reference-chip-Altura de la defensa"),
		).toHaveAttribute("aria-pressed", "true");
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"Altura de la defensa · 10.40 m",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"Faltan 2.30 m",
		);
	});

	it("shows the 24 h trend next to the hero level", () => {
		renderPanel(7.53, 0.33);

		const hero = screen.getByTestId("hero-level-card-ina-puerto-pilcomayo-pna");
		expect(hero).toHaveTextContent("7.53 m");
		expect(hero).toHaveTextContent("+0.33 m en 24 h");
		expect(hero).not.toHaveTextContent("Viene subiendo");
		expect(hero.getAttribute("aria-label")).toContain("Viene subiendo");
	});

	it("shows PNA's 3 h variation and period next to the hero level", () => {
		renderPanel(8.12, 0.03, 3);

		const hero = screen.getByTestId("hero-level-card-ina-puerto-pilcomayo-pna");
		expect(hero).toHaveTextContent("8.12 m");
		expect(hero).toHaveTextContent("+0.03 m cada 3 h");
		expect(hero).not.toHaveTextContent("24 h");
		expect(hero.getAttribute("aria-label")).toContain("+0.03 m cada 3 h");
	});

	it("marks an anomalous jump in the hero while keeping the value visible", () => {
		renderPanelWithStations([
			buildPnaStation(7.6, 0.1, 24, "suspicious_jump"),
			buildStation("ina-mision-la-paz"),
		]);

		const hero = screen.getByTestId("hero-level-card-ina-puerto-pilcomayo-pna");
		expect(hero).toHaveTextContent("7.60 m");
		expect(hero).toHaveTextContent("Posible dato erróneo");
		expect(hero).toHaveTextContent(
			"La variación reciente es inusual; este dato puede estar errado.",
		);
		expect(hero.getAttribute("aria-label")).toContain("Posible dato erróneo");
	});

	it("marks an anomalous jump in station cards without hiding the level", async () => {
		const user = userEvent.setup();
		renderPanelWithStations([
			buildPnaStation(7.6),
			buildSatStation(1.22, "suspicious_jump"),
			buildStation("ina-mision-la-paz"),
		]);

		await user.click(
			screen.getByTestId("toggle-all-measurements-paraguay"),
		);
		const card = screen.getByTestId("level-card-ina-puerto-pilcomayo-sat");
		expect(card).toHaveTextContent("1.22 m");
		expect(card).toHaveTextContent("Posible dato erróneo");
		expect(card.getAttribute("aria-label")).toContain("Posible dato erróneo");
	});

	it("hides the hero and comparator on the Pilcomayo river tab", async () => {
		const user = userEvent.setup();
		renderPanel(8.1);

		await user.click(screen.getByRole("tab", { name: "Río Pilcomayo" }));

		expect(
			screen.queryByTestId("hero-level-card-ina-puerto-pilcomayo-pna"),
		).not.toBeInTheDocument();
		expect(screen.queryByTestId("reference-comparator")).not.toBeInTheDocument();
	});

	it("falls back to the labelled SAT gauge without computing a PNA delta", () => {
		renderPanelWithStations([
			buildPnaStation(null),
			buildSatStation(7.6),
			buildStation("ina-mision-la-paz"),
		]);

		const hero = screen.getByTestId("hero-level-card-ina-puerto-pilcomayo-sat");
		expect(hero).toHaveTextContent("7.60 m");
		expect(hero).toHaveTextContent("PNA S/D");
		expect(hero.getAttribute("aria-label")).toContain(
			"PNA sin dato, mostrando escala SAT",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"9.22 m",
		);
		expect(screen.getByTestId("reference-comparison")).toHaveTextContent(
			"escala PNA",
		);
		expect(screen.getByTestId("reference-comparison")).not.toHaveTextContent(
			"Faltan",
		);
		expect(screen.getByTestId("reference-comparison")).not.toHaveTextContent(
			"Superado por",
		);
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

describe("StationDetailDrawer reference marks", () => {
	it("lists signed deltas per mark only for the PNA station", () => {
		render(
			<StationDetailDrawer
				station={buildPnaStation(8.1)}
				referenceLevels={REFERENCE_LEVELS}
				onClose={vi.fn()}
			/>,
		);

		expect(screen.getByText("Marcas de referencia")).toBeInTheDocument();
		expect(screen.getByText("Variación diaria")).toBeInTheDocument();
		expect(screen.getByText("Altura de la defensa")).toBeInTheDocument();
		expect(screen.getByText("10.40 m")).toBeInTheDocument();
		for (const delta of ["-1.12 m", "-0.70 m", "+0.25 m", "+0.07 m", "-2.30 m"]) {
			expect(screen.getByText(delta)).toBeInTheDocument();
		}
	});

	it("labels a 3 h PNA variation with its real period in the drawer", () => {
		render(
			<StationDetailDrawer
				station={buildPnaStation(8.12, 0.03, 3)}
				referenceLevels={REFERENCE_LEVELS}
				onClose={vi.fn()}
			/>,
		);

		expect(screen.getByText("Variación cada 3 h")).toBeInTheDocument();
		expect(screen.queryByText("Variación diaria")).not.toBeInTheDocument();
	});

	it("shows a prominent quality warning in the drawer while keeping the reading", () => {
		render(
			<StationDetailDrawer
				station={buildSatStation(1.22, "suspicious_jump")}
				referenceLevels={REFERENCE_LEVELS}
				onClose={vi.fn()}
			/>,
		);

		expect(screen.getByTestId("station-quality-warning")).toHaveTextContent(
			"Posible dato erróneo",
		);
		expect(screen.getByTestId("station-quality-warning")).toHaveTextContent(
			"La variación reciente es inusual; este dato puede estar errado.",
		);
		expect(screen.getByTestId("station-quality-warning")).toHaveTextContent(
			"Fuente: INA Alerta5.",
		);
		expect(screen.getByText("1.22 m")).toBeInTheDocument();
	});

	it("omits historical floods for other stations sharing the same port", () => {
		render(
			<StationDetailDrawer
				station={buildStation("ina-puerto-pilcomayo-sat")}
				referenceLevels={REFERENCE_LEVELS}
				onClose={vi.fn()}
			/>,
		);

		expect(screen.queryByText("Marcas de referencia")).not.toBeInTheDocument();
	});
});
