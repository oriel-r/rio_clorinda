import IconNightShelterRaw from "~icons/material-symbols/night-shelter-rounded?raw";
import {
	buildMarkerIconSvg,
	type MarkerIconImageMap,
	type MarkerSvgImageLoader,
} from "@/features/markers/marker-icon-images";
import {
	EVACUATION_CENTER_BASE_COLOR,
	EVACUATION_CENTER_ICON_IMAGE_ID,
} from "@/features/evacuation-centers/evacuation-centers.layers";

export const EVACUATION_CENTER_ICON_SVG_RAW = IconNightShelterRaw;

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
			reject(new Error("No se pudo cargar el ícono del centro de evacuados"));
		};
		image.src = url;
	});
}

export async function registerEvacuationCenterIconImage(
	map: MarkerIconImageMap,
	loader: MarkerSvgImageLoader = loadSvgImage,
): Promise<void> {
	if (
		typeof map.hasImage !== "function" ||
		typeof map.addImage !== "function" ||
		map.hasImage(EVACUATION_CENTER_ICON_IMAGE_ID)
	) {
		return;
	}
	try {
		const image = await loader(
			buildMarkerIconSvg(EVACUATION_CENTER_ICON_SVG_RAW, EVACUATION_CENTER_BASE_COLOR),
		);
		if (!map.hasImage(EVACUATION_CENTER_ICON_IMAGE_ID)) {
			map.addImage(EVACUATION_CENTER_ICON_IMAGE_ID, image, { pixelRatio: 2 });
		}
	} catch (error) {
		console.warn(
			"[rio-clorinda] No se pudo cargar el ícono del centro de evacuados",
			error,
		);
	}
}
