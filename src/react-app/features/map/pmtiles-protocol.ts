import { addProtocol, removeProtocol, setWorkerUrl } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { PMTiles, Protocol } from "pmtiles";
import {
	CLORINDA_MIN_ZOOM,
	CLORINDA_PMTILES_EXTRACT_BBOX,
	CLORINDA_PMTILES_MAX_ZOOM,
} from "@/features/map/map.config";
import {
	createCachedPmtilesSource,
	downloadPmtilesForOffline,
	pruneStalePmtilesCaches,
	type PmtilesOfflineProgress,
	type PmtilesOfflineResult,
} from "@/features/map/pmtiles-tile-cache";

let registeredProtocol: Protocol | null = null;

export function toPmtilesSourceUrl(url: string): string {
	const trimmed = url.trim();
	return trimmed.startsWith("pmtiles://") ? trimmed : `pmtiles://${trimmed}`;
}

export function ensurePmtilesProtocol(pmtilesUrl?: string): Protocol {
	if (registeredProtocol) {
		return registeredProtocol;
	}

	setWorkerUrl(maplibreWorkerUrl);
	const protocol = new Protocol();
	if (pmtilesUrl) {
		// Pre-register an instance backed by the persistent tile cache so
		// visited ranges survive reloads and work offline. The protocol
		// resolves instances by archive URL, so this matches the style's
		// pmtiles:// source without changing how tiles are requested.
		protocol.add(new PMTiles(createCachedPmtilesSource(pmtilesUrl)));
		void pruneStalePmtilesCaches(pmtilesUrl);
	}
	addProtocol("pmtiles", protocol.tile);
	registeredProtocol = protocol;
	return protocol;
}

export interface DownloadClorindaTilesOfflineOptions {
	onProgress?: (progress: PmtilesOfflineProgress) => void;
	signal?: AbortSignal;
}

export function downloadClorindaTilesOffline(
	pmtilesUrl: string,
	options: DownloadClorindaTilesOfflineOptions = {},
): Promise<PmtilesOfflineResult> {
	return downloadPmtilesForOffline(pmtilesUrl, {
		bbox: CLORINDA_PMTILES_EXTRACT_BBOX,
		minZoom: Math.floor(CLORINDA_MIN_ZOOM),
		maxZoom: CLORINDA_PMTILES_MAX_ZOOM,
		onProgress: options.onProgress,
		signal: options.signal,
	});
}

export function resetPmtilesProtocolForTests(): void {
	if (!registeredProtocol) {
		return;
	}
	removeProtocol("pmtiles");
	registeredProtocol = null;
}
