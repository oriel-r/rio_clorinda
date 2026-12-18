import type {
	AgencyId,
	CountryCode,
	FloodStatus,
	HydrometryQualityWarning,
	RiverId,
	ScaleSystem,
	StationSyncStatus,
	TrendDirection,
} from "../../../shared/api";

export const RIVER_LABELS: Record<RiverId, string> = {
	pilcomayo: "Río Pilcomayo",
	paraguay: "Río Paraguay",
};

export const COUNTRY_LABELS: Record<CountryCode, string> = {
	AR: "Argentina",
	PY: "Paraguay",
};

export const AGENCY_LABELS: Record<AgencyId, string> = {
	ina_alerta5: "INA Alerta5",
	pna: "Prefectura Naval Argentina (PNA)",
	dmh_py: "DMH Paraguay",
};

export const SCALE_SYSTEM_LABELS: Record<ScaleSystem, string> = {
	INA_RHN_SAT_ZERO: "Cero RHN-SAT (INA)",
	PNA_PORT_ZERO: "Cero Escala PNA",
	DMH_ANNP_ZERO: "Cero ANNP (DMH)",
};

export interface FloodStatusMeta {
	label: string;
	plainLabel: string;
	bannerClass: string;
	colorHex: string;
	badgeClass: string;
	markerClass: string;
}

export const FLOOD_STATUS_META: Record<FloodStatus, FloodStatusMeta> = {
	normal: {
		label: "Normal",
		plainLabel: "Tranquilo",
		bannerClass:
			"bg-emerald-500/20 text-emerald-950 dark:bg-emerald-500/25 dark:text-emerald-50",
		colorHex: "#10b981",
		badgeClass:
			"border-emerald-600/40 bg-emerald-500/15 text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100",
		markerClass:
			"border-emerald-600/70 bg-background/95 text-foreground dark:border-emerald-400/70",
	},
	low: {
		label: "Aguas bajas",
		plainLabel: "Aguas bajas",
		bannerClass:
			"bg-sky-500/20 text-sky-950 dark:bg-sky-500/25 dark:text-sky-50",
		colorHex: "#0284c7",
		badgeClass:
			"border-sky-600/40 bg-sky-500/15 text-sky-950 dark:border-sky-400/40 dark:bg-sky-500/20 dark:text-sky-100",
		markerClass:
			"border-sky-600/70 bg-background/95 text-foreground dark:border-sky-400/70",
	},
	alert: {
		label: "Alerta",
		plainLabel: "Atención",
		bannerClass:
			"bg-amber-500/25 text-amber-950 dark:bg-amber-500/30 dark:text-amber-50",
		colorHex: "#d97706",
		badgeClass:
			"border-amber-600/60 bg-amber-500/20 text-amber-950 dark:border-amber-400/60 dark:bg-amber-500/25 dark:text-amber-100",
		markerClass:
			"border-amber-600 bg-amber-50/95 text-amber-950 dark:border-amber-400 dark:bg-amber-950/90 dark:text-amber-100",
	},
	evacuation: {
		label: "Evacuación",
		plainLabel: "Peligro",
		bannerClass:
			"bg-red-500/25 text-red-950 dark:bg-red-500/35 dark:text-red-50",
		colorHex: "#dc2626",
		badgeClass:
			"border-destructive/60 bg-destructive/15 text-destructive dark:border-red-400/60 dark:bg-red-500/25 dark:text-red-100",
		markerClass:
			"border-destructive bg-red-50/95 text-red-950 dark:border-red-400 dark:bg-red-950/90 dark:text-red-100",
	},
	unknown: {
		label: "Sin datos",
		plainLabel: "Sin datos",
		bannerClass:
			"bg-muted text-muted-foreground",
		colorHex: "#71717a",
		badgeClass: "border-border bg-muted text-muted-foreground",
		markerClass: "border-border bg-background/95 text-foreground",
	},
};

export interface QualityWarningMeta {
	label: string;
	description: string;
	badgeClass: string;
}

export const QUALITY_WARNING_META: Record<
	HydrometryQualityWarning,
	QualityWarningMeta
> = {
	suspicious_jump: {
		label: "Posible dato erróneo",
		description: "La variación reciente es inusual; este dato puede estar errado.",
		badgeClass:
			"border-amber-600/50 bg-amber-500/15 text-amber-950 dark:border-amber-400/50 dark:bg-amber-500/20 dark:text-amber-100",
	},
};

export interface SyncStatusMeta {
	label: string;
	badgeClass: string;
}

export const SYNC_STATUS_META: Record<StationSyncStatus, SyncStatusMeta> = {
	ok: {
		label: "Actualizado",
		badgeClass:
			"border-emerald-600/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200",
	},
	stale: {
		label: "Desactualizado",
		badgeClass:
			"border-amber-600/50 bg-amber-500/15 text-amber-950 dark:text-amber-200",
	},
	error: {
		label: "Error de sincronización",
		badgeClass:
			"border-destructive/50 bg-destructive/15 text-destructive dark:text-red-200",
	},
	pending: {
		label: "Pendiente",
		badgeClass: "border-border bg-muted text-muted-foreground",
	},
};

export const TREND_DIRECTION_LABELS: Record<TrendDirection, string> = {
	rising: "Viene subiendo",
	falling: "Viene bajando",
	steady: "Se mantiene",
};

export const TREND_SHORT_LABELS: Record<TrendDirection, string> = {
	rising: "Sube",
	falling: "Baja",
	steady: "Estable",
};
