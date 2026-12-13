import { addProtocol, removeProtocol, setWorkerUrl } from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { Protocol } from "pmtiles";

let registeredProtocol: Protocol | null = null;

export function toPmtilesSourceUrl(url: string): string {
	const trimmed = url.trim();
	return trimmed.startsWith("pmtiles://") ? trimmed : `pmtiles://${trimmed}`;
}

export function ensurePmtilesProtocol(): Protocol {
	if (registeredProtocol) {
		return registeredProtocol;
	}

	setWorkerUrl(maplibreWorkerUrl);
	const protocol = new Protocol();
	addProtocol("pmtiles", protocol.tile);
	registeredProtocol = protocol;
	return protocol;
}

export function resetPmtilesProtocolForTests(): void {
	if (!registeredProtocol) {
		return;
	}
	removeProtocol("pmtiles");
	registeredProtocol = null;
}
