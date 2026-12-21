import IconDoNotDisturbOnRaw from "~icons/material-symbols/do-not-disturb-on-rounded?raw";
import {
	buildMarkerIconSvg,
	type MarkerIconImageMap,
	type MarkerSvgImageLoader,
} from "@/features/markers/marker-icon-images";
import { ROAD_CLOSURE_STATE_META } from "@/features/road-closures/road-closure-status";
import {
	ROAD_CLOSURE_STATES,
	type RoadClosureState,
} from "../../../shared/road-closures";

export const ROAD_CLOSURE_ICON_SVG_RAW = IconDoNotDisturbOnRaw;

export function getRoadClosureIconImageId(state: RoadClosureState): string {
	return `road-closure-icon-${state}`;
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const image = new Image();
		image.onload = () => {
			URL.revokeObjectURL(url);
			resolve(image);
		};
		image.onerror = () => {
			URL.revokeObjectURL(url);
			reject(
				new Error("No se pudo cargar el ícono del corte de circulación"),
			);
		};
		image.src = url;
	});
}

export async function registerRoadClosureIconImages(
	map: MarkerIconImageMap,
	loader: MarkerSvgImageLoader = loadSvgImage,
): Promise<void> {
	if (typeof map.hasImage !== "function" || typeof map.addImage !== "function") {
		return;
	}
	await Promise.all(
		ROAD_CLOSURE_STATES.map(async (state) => {
			const id = getRoadClosureIconImageId(state);
			if (map.hasImage(id)) {
				return;
			}
			try {
				const image = await loader(
					buildMarkerIconSvg(
						ROAD_CLOSURE_ICON_SVG_RAW,
						ROAD_CLOSURE_STATE_META[state].colorHex,
					),
				);
				if (!map.hasImage(id)) {
					map.addImage(id, image, { pixelRatio: 2 });
				}
			} catch (error) {
				console.warn(
					`[rio-clorinda] No se pudo cargar el ícono de corte de circulación (${state})`,
					error,
				);
			}
		}),
	);
}
