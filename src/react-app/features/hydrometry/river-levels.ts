import type {
	HydrometryReferenceLevel,
	HydrometryStationSnapshot,
	HydrometryUpstreamTrend,
	RiverId,
	TimePrecision,
} from "../../../shared/api";

export const RIVER_LEVEL_SECTION_ORDER: readonly RiverId[] = [
	"paraguay",
	"pilcomayo",
];

export const STATION_ORDER_BY_RIVER: Record<RiverId, readonly string[]> = {
	paraguay: [
		"dmh-concepcion",
		"dmh-remanso",
		"dmh-asuncion",
		"dmh-ita-enramada",
		"ina-puerto-pilcomayo-pna",
		"ina-puerto-pilcomayo-sat",
		"dmh-villeta",
		"ina-formosa-sat",
	],
	pilcomayo: ["ina-mision-la-paz", "ina-villa-guemes"],
};

const STATION_DISPLAY_NAMES: Readonly<Record<string, string>> = {
	"dmh-concepcion": "Concepción",
	"dmh-remanso": "Puente Remanso",
	"ina-mision-la-paz": "Misión La Paz",
	"ina-puerto-pilcomayo-pna": "Puerto Pilcomayo · PNA",
	"ina-puerto-pilcomayo-sat": "Puerto Pilcomayo · SAT",
};

const DOWNSTREAM_STATION_IDS: ReadonlySet<string> = new Set([
	"dmh-villeta",
	"ina-formosa-sat",
]);

const CLORINDA_STATION_IDS: ReadonlySet<string> = new Set([
	"ina-puerto-pilcomayo-pna",
	"ina-puerto-pilcomayo-sat",
]);

export function getRiverLevelStationDisplayName(
	station: Pick<HydrometryStationSnapshot, "id" | "name">,
): string {
	return (
		STATION_DISPLAY_NAMES[station.id] ??
		station.name.replace(/\s*\((?:Upstream|Correlated)[^)]*\)\s*$/i, "").trim()
	);
}

export function getRiverLevelZoneLabel(
	station: Pick<HydrometryStationSnapshot, "id" | "role">,
): string | null {
	if (station.role === "upstream") {
		return "Río arriba · nos avisa con tiempo";
	}
	if (CLORINDA_STATION_IDS.has(station.id)) {
		return "Acá, en Clorinda";
	}
	if (DOWNSTREAM_STATION_IDS.has(station.id)) {
		return "Río abajo";
	}
	return null;
}

export interface RiverLevelRow {
	station: HydrometryStationSnapshot;
	trend: HydrometryUpstreamTrend | null;
	river: RiverId;
	displayName: string;
	zoneLabel: string | null;
	isVisibleOnMap: boolean | null;
	observedAt: string | null;
	observationTimePrecision: TimePrecision | null;
}

export interface RiverLevelObservedAt {
	observedAt: string;
	timePrecision: TimePrecision;
}

export function getRiverLevelObservedAt(row: {
	station: HydrometryStationSnapshot;
	trend: HydrometryUpstreamTrend | null;
}): RiverLevelObservedAt | null {
	const lastTrendPoint = row.trend?.points[row.trend.points.length - 1];
	if (lastTrendPoint) {
		return { observedAt: lastTrendPoint.observedAt, timePrecision: "instant" };
	}
	const reading = row.station.reading;
	if (reading) {
		return {
			observedAt: reading.observedAt,
			timePrecision: reading.timePrecision,
		};
	}
	return null;
}

export interface RiverLevelSection {
	river: RiverId;
	rows: RiverLevelRow[];
}

export type ReferenceComparisonState =
	| "below"
	| "equal"
	| "above"
	| "unavailable";

export interface ReferenceComparison {
	state: ReferenceComparisonState;
	deltaMeters: number | null;
}

export function compareToReferenceLevel(
	currentLevelMeters: number | null | undefined,
	reference: Pick<HydrometryReferenceLevel, "levelMeters">,
): ReferenceComparison {
	if (
		typeof currentLevelMeters !== "number" ||
		!Number.isFinite(currentLevelMeters)
	) {
		return { state: "unavailable", deltaMeters: null };
	}
	const rawDelta =
		Math.round((currentLevelMeters - reference.levelMeters) * 100) / 100;
	const deltaMeters = Object.is(rawDelta, -0) ? 0 : rawDelta;
	return {
		state: deltaMeters < 0 ? "below" : deltaMeters > 0 ? "above" : "equal",
		deltaMeters,
	};
}

export function getReferenceLevelsForStation(
	referenceLevels: readonly HydrometryReferenceLevel[] | undefined,
	stationId: string,
): HydrometryReferenceLevel[] {
	return (referenceLevels ?? [])
		.filter((reference) => reference.stationId === stationId)
		.sort((left, right) => left.peakObservedAt.localeCompare(right.peakObservedAt));
}

export interface BuildRiverLevelRowsInput {
	stations: readonly HydrometryStationSnapshot[];
	upstreamTrends: readonly HydrometryUpstreamTrend[];
	visibleStationIds?: ReadonlySet<string> | readonly string[] | null;
}

export function buildRiverLevelRows({
	stations,
	upstreamTrends,
	visibleStationIds = null,
}: BuildRiverLevelRowsInput): RiverLevelSection[] {
	const trendsByStationId = new Map<string, HydrometryUpstreamTrend>();
	for (const trend of upstreamTrends) {
		if (!trendsByStationId.has(trend.stationId)) {
			trendsByStationId.set(trend.stationId, trend);
		}
	}

	const visibleIds =
		visibleStationIds === null ? null : new Set(visibleStationIds);

	const orderIndexByStationId = new Map<string, number>();
	for (const order of Object.values(STATION_ORDER_BY_RIVER)) {
		order.forEach((stationId, index) => {
			orderIndexByStationId.set(stationId, index);
		});
	}

	const rowsByRiver = new Map<RiverId, RiverLevelRow[]>();
	for (const station of stations) {
		const trend = trendsByStationId.get(station.id) ?? null;
		const observed = getRiverLevelObservedAt({ station, trend });
		const row: RiverLevelRow = {
			station,
			trend,
			river: station.river,
			displayName: getRiverLevelStationDisplayName(station),
			zoneLabel: getRiverLevelZoneLabel(station),
			isVisibleOnMap:
				visibleIds === null ? null : visibleIds.has(station.id),
			observedAt: observed?.observedAt ?? null,
			observationTimePrecision: observed?.timePrecision ?? null,
		};
		const existing = rowsByRiver.get(station.river);
		if (existing) {
			existing.push(row);
		} else {
			rowsByRiver.set(station.river, [row]);
		}
	}

	return RIVER_LEVEL_SECTION_ORDER.filter((river) =>
		rowsByRiver.has(river),
	).map((river) => {
		const rows = [...(rowsByRiver.get(river) ?? [])];
		rows.sort((left, right) => {
			const leftOrder =
				orderIndexByStationId.get(left.station.id) ?? Number.MAX_SAFE_INTEGER;
			const rightOrder =
				orderIndexByStationId.get(right.station.id) ??
				Number.MAX_SAFE_INTEGER;
			return leftOrder - rightOrder;
		});
		return { river, rows };
	});
}
