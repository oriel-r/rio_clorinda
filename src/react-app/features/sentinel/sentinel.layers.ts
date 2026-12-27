import type { CustomMapLayerDefinition } from "@/features/map/layers.types";
import {
	boundsToImageCoordinates,
	type SentinelScan,
	type SentinelSensor,
} from "../../../shared/sentinel";

export const SENTINEL_2_LAYER_ID = "sentinel-2-water";
export const SENTINEL_1_LAYER_ID = "sentinel-1-water";

export const SENTINEL_SENSOR_META: Record<
	SentinelSensor,
	{
		label: string;
		shortLabel: string;
		description: string;
		waterColorHex: string;
		saturatedColorHex: string;
		waterLabel: string;
		saturatedLabel: string;
		layerId: string;
		order: number;
	}
> = {
	"sentinel-2": {
		label: "Sentinel-2 (Óptico)",
		shortLabel: "S2",
		description: "Alta nitidez sin nubes (NDWI/MNDWI)",
		waterColorHex: "#0284c7",
		saturatedColorHex: "#38bdf8",
		waterLabel: "Agua acumulada",
		saturatedLabel: "Suelo anegado",
		layerId: SENTINEL_2_LAYER_ID,
		order: 1,
	},
	"sentinel-1": {
		label: "Sentinel-1 (Radar SAR)",
		shortLabel: "S1",
		description: "Atraviesa nubes y lluvia",
		waterColorHex: "#6366f1",
		saturatedColorHex: "#a78bfa",
		waterLabel: "Agua detectada (radar)",
		saturatedLabel: "Humedad alta / anegado",
		layerId: SENTINEL_1_LAYER_ID,
		order: 2,
	},
};

export function pickSelectedSentinelScan(
	scans: readonly SentinelScan[],
	selectedScanId: string | null,
): SentinelScan | null {
	if (scans.length === 0) {
		return null;
	}
	if (selectedScanId) {
		const matched = scans.find((scan) => scan.id === selectedScanId);
		if (matched) {
			return matched;
		}
	}
	return scans[0] ?? null;
}

export function createSentinelLayerDefinition(
	sensor: SentinelSensor,
	scan: SentinelScan,
	options: { visible: boolean; opacity: number },
): CustomMapLayerDefinition {
	const meta = SENTINEL_SENSOR_META[sensor];
	const sourceId = `${meta.layerId}-source`;
	return {
		id: meta.layerId,
		sourceId,
		source: {
			type: "image",
			url: scan.imageUrl,
			coordinates: boundsToImageCoordinates(scan.bounds),
		},
		slot: "below-labels",
		order: meta.order,
		visible: options.visible,
		opacity: options.opacity,
		interactive: false,
		layers: [
			{
				id: `${meta.layerId}-raster`,
				type: "raster",
				source: sourceId,
				paint: {
					"raster-opacity": 1,
					"raster-fade-duration": 0,
				},
			},
		],
	};
}
