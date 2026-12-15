import {
	PUMPING_STATION_STATUSES,
	type PumpingStationStatus,
} from "../../../shared/pumping-stations";

export interface PumpingStationStatusMeta {
	id: PumpingStationStatus;
	label: string;
	colorHex: string;
	badgeClass: string;
}

export const PUMPING_STATION_STATUS_META: Record<
	PumpingStationStatus,
	PumpingStationStatusMeta
> = {
	unknown: {
		id: "unknown",
		label: "Sin datos",
		colorHex: "#71717a",
		badgeClass:
			"border-zinc-500/40 bg-zinc-500/15 text-zinc-950 dark:border-zinc-400/40 dark:bg-zinc-500/20 dark:text-zinc-100",
	},
	running: {
		id: "running",
		label: "Funcionando",
		colorHex: "#16a34a",
		badgeClass:
			"border-emerald-600/40 bg-emerald-500/15 text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100",
	},
	stopped: {
		id: "stopped",
		label: "Apagada",
		colorHex: "#eab308",
		badgeClass:
			"border-yellow-600/40 bg-yellow-500/15 text-yellow-950 dark:border-yellow-400/40 dark:bg-yellow-500/20 dark:text-yellow-100",
	},
};

export const PUMPING_STATION_STATUS_OPTIONS = PUMPING_STATION_STATUSES.map(
	(status) => PUMPING_STATION_STATUS_META[status],
);
