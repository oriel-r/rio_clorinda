import type { SentinelBounds, SentinelSensor } from "../../../../shared/sentinel";

export const PNG_SIGNATURE = [
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
] as const;

export function hasPngSignature(bytes: Uint8Array): boolean {
	if (bytes.byteLength < PNG_SIGNATURE.length) {
		return false;
	}
	for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
		if (bytes[i] !== PNG_SIGNATURE[i]) {
			return false;
		}
	}
	return true;
}

export interface SentinelCatalogScene {
	sceneId: string;
	capturedAt: string;
	cloudCoverPct: number | null;
}

export interface SentinelCatalogSearchOptions {
	fromIso: string;
	toIso: string;
	bbox: SentinelBounds;
	maxCloudCoverPct?: number;
	limit?: number;
}

export interface SentinelRenderOptions {
	sceneId: string;
	capturedAt: string;
	bbox: SentinelBounds;
	width: number;
	height: number;
}

export interface SentinelProviderClient {
	readonly providerName: "cdse" | "planetary-computer";
	readonly imageWidth: number;
	readonly imageHeight: number;
	searchCatalog(
		sensor: SentinelSensor,
		options: SentinelCatalogSearchOptions,
	): Promise<SentinelCatalogScene[]>;
	renderWaterMaskPng(
		sensor: SentinelSensor,
		options: SentinelRenderOptions,
	): Promise<Uint8Array>;
}

/**
 * Collapses adjacent swath granules captured on the same UTC date into one
 * scene per pass so the history list shows passes instead of duplicate halves.
 */
export function deduplicateScenesByUtcDate(
	scenes: readonly SentinelCatalogScene[],
	sensor: SentinelSensor,
): SentinelCatalogScene[] {
	const byDate = new Map<string, SentinelCatalogScene>();
	for (const scene of scenes) {
		const dateKey = scene.capturedAt.slice(0, 10);
		const existing = byDate.get(dateKey);
		if (!existing) {
			byDate.set(dateKey, scene);
			continue;
		}
		if (sensor === "sentinel-2") {
			const sceneCc = scene.cloudCoverPct ?? 100;
			const existingCc = existing.cloudCoverPct ?? 100;
			if (
				sceneCc < existingCc ||
				(sceneCc === existingCc && scene.capturedAt > existing.capturedAt)
			) {
				byDate.set(dateKey, scene);
			}
			continue;
		}
		if (scene.capturedAt > existing.capturedAt) {
			byDate.set(dateKey, scene);
		}
	}
	return [...byDate.values()].sort((a, b) =>
		b.capturedAt.localeCompare(a.capturedAt),
	);
}
