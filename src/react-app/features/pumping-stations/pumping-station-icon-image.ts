import IconWaterPumpRaw from "~icons/material-symbols/water-pump-rounded?raw";
import {
	buildMarkerIconSvg,
	type MarkerIconImageMap,
	type MarkerSvgImageLoader,
} from "@/features/markers/marker-icon-images";
import {
	PUMPING_STATION_BASE_COLOR,
	PUMPING_STATION_ICON_IMAGE_ID,
} from "@/features/pumping-stations/pumping-stations.layers";

export const PUMPING_STATION_ICON_SVG_RAW = IconWaterPumpRaw;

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
			reject(new Error("No se pudo cargar el ícono de la estación"));
		};
		image.src = url;
	});
}

export async function registerPumpingStationIconImage(
	map: MarkerIconImageMap,
	loader: MarkerSvgImageLoader = loadSvgImage,
): Promise<void> {
	if (
		typeof map.hasImage !== "function" ||
		typeof map.addImage !== "function" ||
		map.hasImage(PUMPING_STATION_ICON_IMAGE_ID)
	) {
		return;
	}
	try {
		const image = await loader(
			buildMarkerIconSvg(PUMPING_STATION_ICON_SVG_RAW, PUMPING_STATION_BASE_COLOR),
		);
		if (!map.hasImage(PUMPING_STATION_ICON_IMAGE_ID)) {
			map.addImage(PUMPING_STATION_ICON_IMAGE_ID, image, { pixelRatio: 2 });
		}
	} catch (error) {
		console.warn(
			"[rio-clorinda] No se pudo cargar el ícono de la estación de bombeo",
			error,
		);
	}
}
