import IconDoNotDisturbOn from "~icons/material-symbols/do-not-disturb-on-rounded";
import IconSchedule from "~icons/material-symbols/schedule-rounded";
import type { RoadClosureState } from "../../../shared/road-closures";

export interface RoadClosureStateMeta {
	id: RoadClosureState;
	label: string;
	fullLabel: string;
	colorHex: string;
	badgeClass: string;
	icon: typeof IconDoNotDisturbOn;
}

export const ROAD_CLOSURE_STATE_META: Record<
	RoadClosureState,
	RoadClosureStateMeta
> = {
	active: {
		id: "active",
		label: "Cortado",
		fullLabel: "Circulación cortada",
		colorHex: "#b91c1c",
		badgeClass:
			"border-red-700/40 bg-red-600/15 text-red-950 dark:border-red-400/40 dark:bg-red-500/20 dark:text-red-100",
		icon: IconDoNotDisturbOn,
	},
	scheduled: {
		id: "scheduled",
		label: "Corte programado",
		fullLabel: "Corte programado",
		colorHex: "#d97706",
		badgeClass:
			"border-amber-600/40 bg-amber-500/15 text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-100",
		icon: IconSchedule,
	},
};

const ARGENTINA_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	timeZone: "America/Argentina/Buenos_Aires",
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

export function formatRoadClosureDateTime(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	return ARGENTINA_DATE_TIME_FORMATTER.format(date);
}
