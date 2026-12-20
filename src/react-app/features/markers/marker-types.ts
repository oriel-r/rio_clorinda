import IconBolt from "~icons/material-symbols/electric-bolt-rounded";
import IconBoltRaw from "~icons/material-symbols/electric-bolt-rounded?raw";
import IconFlood from "~icons/material-symbols/flood-rounded";
import IconFloodRaw from "~icons/material-symbols/flood-rounded?raw";
import IconPin from "~icons/material-symbols/pin-drop-rounded";
import IconPinRaw from "~icons/material-symbols/pin-drop-rounded?raw";
import IconTree from "~icons/material-symbols/park-rounded";
import IconTreeRaw from "~icons/material-symbols/park-rounded?raw";
import IconDonations from "~icons/material-symbols/volunteer-activism-rounded";
import IconDonationsRaw from "~icons/material-symbols/volunteer-activism-rounded?raw";
import {
	CREATABLE_MARKER_TYPES,
	type CreatableMarkerType,
	DONATION_CATEGORIES,
	type DonationCategory,
	type MarkerType,
} from "../../../shared/markers";

export type MarkerTypeGroup = "hazard" | "aid";

export interface MarkerTypeMeta {
	id: MarkerType;
	label: string;
	hint: string;
	group: MarkerTypeGroup | null;
	groupLabel: string | null;
	icon: typeof IconFlood;
	iconSvgRaw: string;
	colorHex: string;
	descriptionPlaceholder: string;
	badgeClass: string;
}

export const MARKER_GROUP_LABELS: Record<MarkerTypeGroup, string> = {
	hazard: "Peligros",
	aid: "Ayuda",
};

export const MARKER_TYPE_META: Record<MarkerType, MarkerTypeMeta> = {
	"calle-inundada": {
		id: "calle-inundada",
		label: "Calle inundada",
		hint: "Agua sobre la calle",
		group: "hazard",
		groupLabel: MARKER_GROUP_LABELS.hazard,
		icon: IconFlood,
		iconSvgRaw: IconFloodRaw,
		colorHex: "#2563eb",
		descriptionPlaceholder: "Ej.: no se puede pasar en auto",
		badgeClass:
			"border-blue-600/40 bg-blue-500/15 text-blue-950 dark:border-blue-400/40 dark:bg-blue-500/20 dark:text-blue-100",
	},
	"arbol-caido": {
		id: "arbol-caido",
		label: "Árbol caído",
		hint: "Obstáculo en la vía",
		group: "hazard",
		groupLabel: MARKER_GROUP_LABELS.hazard,
		icon: IconTree,
		iconSvgRaw: IconTreeRaw,
		colorHex: "#b45309",
		descriptionPlaceholder: "Ej.: tapa toda la calle",
		badgeClass:
			"border-amber-700/40 bg-amber-600/15 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-100",
	},
	"poste-caido": {
		id: "poste-caido",
		label: "Poste caído",
		hint: "Tendido eléctrico en el suelo",
		group: "hazard",
		groupLabel: MARKER_GROUP_LABELS.hazard,
		icon: IconBolt,
		iconSvgRaw: IconBoltRaw,
		colorHex: "#dc2626",
		descriptionPlaceholder: "Ej.: cables en el suelo",
		badgeClass:
			"border-red-600/40 bg-red-500/15 text-red-950 dark:border-red-400/40 dark:bg-red-500/20 dark:text-red-100",
	},
	"punto-de-donaciones": {
		id: "punto-de-donaciones",
		label: "Punto de donaciones",
		hint: "Ropa, alimentos y más",
		group: "aid",
		groupLabel: MARKER_GROUP_LABELS.aid,
		icon: IconDonations,
		iconSvgRaw: IconDonationsRaw,
		colorHex: "#059669",
		descriptionPlaceholder: "Ej.: horarios, dirección o detalles",
		badgeClass:
			"border-emerald-600/40 bg-emerald-500/15 text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100",
	},
	"sin-clasificar": {
		id: "sin-clasificar",
		label: "Sin especificar",
		hint: "Marcador anterior sin tipo",
		group: null,
		groupLabel: null,
		icon: IconPin,
		iconSvgRaw: IconPinRaw,
		colorHex: "#71717a",
		descriptionPlaceholder: "",
		badgeClass:
			"border-zinc-500/40 bg-zinc-500/15 text-zinc-950 dark:border-zinc-400/40 dark:bg-zinc-500/20 dark:text-zinc-100",
	},
};

export const CREATABLE_MARKER_TYPE_META: MarkerTypeMeta[] =
	CREATABLE_MARKER_TYPES.map((id) => MARKER_TYPE_META[id]);

export function getMarkerTypeMeta(
	type: MarkerType,
): MarkerTypeMeta {
	return MARKER_TYPE_META[type];
}

export function isCreatableMarkerType(
	type: MarkerType,
): type is CreatableMarkerType {
	return type !== "sin-clasificar";
}

export const DONATION_CATEGORY_LABELS: Record<DonationCategory, string> = {
	alimentos: "Alimentos",
	"agua-potable": "Agua potable",
	"ropa-y-calzado": "Ropa y calzado",
	"colchones-y-frazadas": "Colchones y frazadas",
	"higiene-y-limpieza": "Higiene y limpieza",
	medicamentos: "Medicamentos",
	"alimento-para-mascotas": "Alimento para mascotas",
	otros: "Otros",
};

export const DONATION_CATEGORY_OPTIONS: ReadonlyArray<{
	id: DonationCategory;
	label: string;
}> = DONATION_CATEGORIES.map((id) => ({
	id,
	label: DONATION_CATEGORY_LABELS[id],
}));

export function getDonationCategoryLabel(category: DonationCategory): string {
	return DONATION_CATEGORY_LABELS[category];
}
