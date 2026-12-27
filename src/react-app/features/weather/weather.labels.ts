import type { ComponentType, SVGProps } from "react";
import IconCloud from "~icons/material-symbols/cloud-rounded";
import IconFoggy from "~icons/material-symbols/foggy-rounded";
import IconPartlyCloudy from "~icons/material-symbols/partly-cloudy-day-rounded";
import IconRainyHeavy from "~icons/material-symbols/rainy-heavy-rounded";
import IconRainyLight from "~icons/material-symbols/rainy-light-rounded";
import IconRainy from "~icons/material-symbols/rainy-rounded";
import IconSunny from "~icons/material-symbols/sunny-rounded";
import IconThunderstorm from "~icons/material-symbols/thunderstorm-rounded";
import IconHail from "~icons/material-symbols/weather-hail-rounded";
import type {
	RainfallSource,
	WeatherAlertAgency,
	WeatherAlertSeverity,
	WeatherCityId,
} from "../../../shared/api";

export type WeatherIconComponent = ComponentType<SVGProps<SVGSVGElement>>;

export const WEATHER_CITY_LABELS: Record<WeatherCityId, string> = {
	clorinda: "Clorinda",
	asuncion: "Asunción",
};

export const RAINFALL_SOURCE_LABELS: Record<RainfallSource, string> = {
	ina_alerta5: "Medido · INA",
	dmh_py: "Medido · DMH",
	open_meteo: "Estimado · Open-Meteo",
};

export const ALERT_AGENCY_LABELS: Record<WeatherAlertAgency, string> = {
	smn_ar: "Oficial · SMN",
	dmh_py: "Oficial · DMH",
	open_meteo: "Pronóstico",
};

export const ALERT_SEVERITY_META: Record<
	WeatherAlertSeverity,
	{
		label: string;
		dotClass: string;
		containerClass: string;
		rowClass: string;
		badgeClass: string;
		iconClass: string;
	}
> = {
	yellow: {
		label: "Amarilla",
		dotClass: "bg-amber-500",
		containerClass:
			"border-amber-500/40 bg-amber-500/15 text-amber-950 dark:border-amber-400/45 dark:bg-amber-500/20 dark:text-amber-50",
		rowClass:
			"border-amber-500/35 bg-amber-500/12 text-amber-950 hover:bg-amber-500/18 dark:border-amber-400/40 dark:bg-amber-500/16 dark:text-amber-50 dark:hover:bg-amber-500/22",
		badgeClass:
			"bg-amber-500/25 text-amber-950 dark:bg-amber-500/30 dark:text-amber-100",
		iconClass: "text-amber-700 dark:text-amber-300",
	},
	orange: {
		label: "Naranja",
		dotClass: "bg-orange-500",
		containerClass:
			"border-orange-500/45 bg-orange-500/15 text-orange-950 dark:border-orange-400/50 dark:bg-orange-500/20 dark:text-orange-50",
		rowClass:
			"border-orange-500/40 bg-orange-500/12 text-orange-950 hover:bg-orange-500/18 dark:border-orange-400/45 dark:bg-orange-500/18 dark:text-orange-50 dark:hover:bg-orange-500/24",
		badgeClass:
			"bg-orange-500/25 text-orange-950 dark:bg-orange-500/30 dark:text-orange-100",
		iconClass: "text-orange-700 dark:text-orange-300",
	},
	red: {
		label: "Roja",
		dotClass: "bg-red-600",
		containerClass:
			"border-red-600/45 bg-red-600/15 text-red-950 dark:border-red-400/50 dark:bg-red-500/25 dark:text-red-50",
		rowClass:
			"border-red-600/40 bg-red-600/12 text-red-950 hover:bg-red-600/18 dark:border-red-400/45 dark:bg-red-500/20 dark:text-red-50 dark:hover:bg-red-500/26",
		badgeClass:
			"bg-red-600/25 text-red-950 dark:bg-red-500/35 dark:text-red-100",
		iconClass: "text-red-700 dark:text-red-300",
	},
};

export interface WeatherCodeMeta {
	label: string;
	icon: WeatherIconComponent;
}

export function getWmoCodeMeta(code: number): WeatherCodeMeta {
	if (code === 0) {
		return { label: "Despejado", icon: IconSunny };
	}
	if (code === 1) {
		return { label: "Mayormente despejado", icon: IconSunny };
	}
	if (code === 2) {
		return { label: "Parcialmente nublado", icon: IconPartlyCloudy };
	}
	if (code === 3) {
		return { label: "Nublado", icon: IconCloud };
	}
	if (code === 45 || code === 48) {
		return { label: "Niebla", icon: IconFoggy };
	}
	if (code >= 51 && code <= 57) {
		return { label: "Llovizna", icon: IconRainyLight };
	}
	if (code === 61 || code === 80) {
		return { label: "Lluvia débil", icon: IconRainyLight };
	}
	if (code === 63 || code === 81 || code === 66 || code === 67) {
		return { label: "Lluvia moderada", icon: IconRainy };
	}
	if (code === 65 || code === 82) {
		return { label: "Lluvia fuerte", icon: IconRainyHeavy };
	}
	if (code >= 71 && code <= 77) {
		return { label: "Aguanieve", icon: IconHail };
	}
	if (code === 95) {
		return { label: "Tormenta eléctrica", icon: IconThunderstorm };
	}
	if (code === 96 || code === 99) {
		return { label: "Tormenta con granizo", icon: IconThunderstorm };
	}
	return { label: "Nublado", icon: IconCloud };
}
