import {
	pickFreshestSensor,
	SENTINEL_AOI_BOUNDS,
	SENTINEL_MAX_CLOUD_COVER_PCT,
	SENTINEL_RETENTION_DAYS,
	SENTINEL_SENSORS,
	type SentinelScan,
	type SentinelSensor,
	type SentinelSensorSummary,
	type SentinelSnapshotResponse,
	type SentinelSyncResponse,
	type SentinelSyncStatus,
} from "../../../shared/sentinel";
import { createLogger, type Logger } from "../../platform/cloudflare/logger";
import type { MediaStorage } from "../../platform/cloudflare/r2-storage";
import type { FetchFn } from "../hydrometry/sources/types";
import type { SentinelRepository } from "./sentinel.repository";
import type {
	SentinelScanRow,
	SentinelSourceStateRow,
} from "./sentinel.schema";
import { createCdseClient } from "./sources/cdse-client";
import { createPlanetaryComputerClient } from "./sources/planetary-computer-client";
import type { SentinelProviderClient } from "./sources/types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SYNC_CADENCE_MS = 6 * HOUR_MS;
const MAX_BACKOFF_MS = 24 * HOUR_MS;
const LEASE_MS = 2 * 60 * 1000;
const MAX_NEW_SCENES_PER_SENSOR_RUN = 3;

export interface SentinelServiceOptions {
	repository: SentinelRepository;
	storage: MediaStorage;
	publicMediaBaseUrl?: string;
	cdseClientId?: string;
	cdseClientSecret?: string;
	provider?: SentinelProviderClient;
	fetchFn?: FetchFn;
	now?: () => Date;
	logger?: Logger;
}

export interface SentinelImageContent {
	body: ReadableStream;
	contentType: string;
	size: number;
	etag?: string;
}

function buildScanId(sensor: SentinelSensor, capturedAtIso: string): string {
	const prefix = sensor === "sentinel-2" ? "s2" : "s1";
	const compact = capturedAtIso.replaceAll(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
	return `${prefix}-${compact}`;
}

function bytesToStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(bytes);
			controller.close();
		},
	});
}

function resolveImageUrl(
	row: Pick<SentinelScanRow, "id" | "r2Key">,
	publicMediaBaseUrl: string | undefined,
): string {
	const trimmedBase = publicMediaBaseUrl?.trim().replace(/\/+$/, "");
	if (trimmedBase) {
		return `${trimmedBase}/${row.r2Key}`;
	}
	return `/api/sentinel/scans/${encodeURIComponent(row.id)}/image`;
}

function toScanContract(
	row: SentinelScanRow,
	publicMediaBaseUrl: string | undefined,
): SentinelScan {
	return {
		id: row.id,
		sensor: row.sensor,
		sceneId: row.sceneId,
		capturedAt: row.capturedAt,
		cloudCoverPct: row.cloudCoverPct,
		imageUrl: resolveImageUrl(row, publicMediaBaseUrl),
		width: row.width,
		height: row.height,
		bounds: [row.bboxWest, row.bboxSouth, row.bboxEast, row.bboxNorth],
	};
}

function resolveSyncStatus(
	state: SentinelSourceStateRow | undefined,
): SentinelSyncStatus {
	if (!state || !state.lastAttemptAt) {
		return "pending";
	}
	return state.consecutiveFailures > 0 ? "error" : "ok";
}

function computeBackoffMs(consecutiveFailures: number): number {
	if (consecutiveFailures <= 0) {
		return SYNC_CADENCE_MS;
	}
	return Math.min(SYNC_CADENCE_MS * 2 ** (consecutiveFailures - 1), MAX_BACKOFF_MS);
}

function isSourceDue(
	state: SentinelSourceStateRow | undefined,
	nowMs: number,
): boolean {
	if (!state || !state.nextAttemptAt) {
		return true;
	}
	const nextAttemptMs = Date.parse(state.nextAttemptAt);
	return !Number.isFinite(nextAttemptMs) || nextAttemptMs <= nowMs;
}

export function createSentinelService(options: SentinelServiceOptions) {
	const { repository, storage } = options;
	const now = options.now ?? (() => new Date());
	const logger = options.logger ?? createLogger(["sentinel", "service"]);

	const clientId = options.cdseClientId?.trim();
	const clientSecret = options.cdseClientSecret?.trim();
	// Prefer official CDSE when OAuth credentials are configured; otherwise use
	// Microsoft Planetary Computer's public STAC + TiTiler for real Sentinel imagery.
	const provider: SentinelProviderClient =
		options.provider ??
		(clientId && clientSecret
			? createCdseClient({
					clientId,
					clientSecret,
					fetchFn: options.fetchFn,
					now,
				})
			: createPlanetaryComputerClient({
					fetchFn: options.fetchFn,
					now,
				}));

	async function pruneExpiredScans(cutoffIso: string): Promise<number> {
		const expired = await repository.listExpiredScans(cutoffIso);
		if (expired.length === 0) {
			return 0;
		}
		for (const scan of expired) {
			try {
				await storage.delete(scan.r2Key);
			} catch (error) {
				logger.warn("Failed to delete expired Sentinel object from R2", {
					id: scan.id,
					r2Key: scan.r2Key,
					error: error instanceof Error ? error.message : String(error),
				});
			}
		}
		await repository.deleteScansByIds(expired.map((item) => item.id));
		return expired.length;
	}

	async function syncSensors(input: {
		force: boolean;
		maxNewPerSensor: number;
	}): Promise<SentinelSyncResponse | null> {
		const startedDate = now();
		const startedAt = startedDate.toISOString();
		const nowMs = startedDate.getTime();
		const cutoffIso = new Date(
			nowMs - SENTINEL_RETENTION_DAYS * DAY_MS,
		).toISOString();

		const states = await repository.getAllSourceStates();
		const stateBySensor = new Map(states.map((s) => [s.sourceId, s]));

		const sensorsToRun = input.force
			? [...SENTINEL_SENSORS]
			: SENTINEL_SENSORS.filter((sensor) =>
					isSourceDue(stateBySensor.get(sensor), nowMs),
				);

		if (sensorsToRun.length === 0) {
			return null;
		}

		let addedCount = 0;
		const sensorsProcessed: SentinelSensor[] = [];
		const errors: string[] = [];

		for (const sensor of sensorsToRun) {
			const owner = `${sensor}-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
			const lease = await repository.claimSourceLease({
				sourceId: sensor,
				owner,
				nowIso: startedAt,
				leaseExpiresAtIso: new Date(nowMs + LEASE_MS).toISOString(),
				ignoreNextAttempt: input.force,
			});
			if (!lease) {
				continue;
			}

			sensorsProcessed.push(sensor);
			const previousFailures = lease.consecutiveFailures;

			try {
				const catalogScenes = await provider.searchCatalog(sensor, {
					fromIso: cutoffIso,
					toIso: startedAt,
					bbox: [...SENTINEL_AOI_BOUNDS],
					maxCloudCoverPct: SENTINEL_MAX_CLOUD_COVER_PCT,
				});

				const existingSceneIds = await repository.findExistingSceneIds(
					catalogScenes.map((scene) => scene.sceneId),
				);
				const missing = catalogScenes
					.filter((scene) => !existingSceneIds.has(scene.sceneId))
					.slice(0, input.maxNewPerSensor);

				for (const scene of missing) {
					const pngBytes = await provider.renderWaterMaskPng(sensor, {
						sceneId: scene.sceneId,
						capturedAt: scene.capturedAt,
						bbox: [...SENTINEL_AOI_BOUNDS],
						width: provider.imageWidth,
						height: provider.imageHeight,
					});
					const scanId = buildScanId(sensor, scene.capturedAt);
					const r2Key = `sentinel/${sensor}/${scanId}.png`;
					await storage.put(r2Key, bytesToStream(pngBytes), "image/png");
					await repository.upsertScan({
						id: scanId,
						sensor,
						sceneId: scene.sceneId,
						capturedAt: scene.capturedAt,
						cloudCoverPct: scene.cloudCoverPct,
						r2Key,
						contentType: "image/png",
						sizeBytes: pngBytes.byteLength,
						width: provider.imageWidth,
						height: provider.imageHeight,
						bboxWest: SENTINEL_AOI_BOUNDS[0],
						bboxSouth: SENTINEL_AOI_BOUNDS[1],
						bboxEast: SENTINEL_AOI_BOUNDS[2],
						bboxNorth: SENTINEL_AOI_BOUNDS[3],
						createdAt: now().toISOString(),
					});
					addedCount += 1;
				}

				const completedNow = now();
				await repository.releaseSourceLease({
					sourceId: sensor,
					owner,
					nowIso: completedNow.toISOString(),
					succeeded: true,
					consecutiveFailures: 0,
					nextAttemptAtIso: new Date(
						completedNow.getTime() + SYNC_CADENCE_MS,
					).toISOString(),
					lastError: null,
				});
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				errors.push(`${sensor}: ${message}`);
				const nextFailures = previousFailures + 1;
				const failedNow = now();
				await repository.releaseSourceLease({
					sourceId: sensor,
					owner,
					nowIso: failedNow.toISOString(),
					succeeded: false,
					consecutiveFailures: nextFailures,
					nextAttemptAtIso: new Date(
						failedNow.getTime() + computeBackoffMs(nextFailures),
					).toISOString(),
					lastError: message.slice(0, 500),
				});
				logger.error("Sentinel sensor sync failed", {
					provider: provider.providerName,
					sensor,
					error: message,
				});
			}
		}

		if (sensorsProcessed.length === 0) {
			return null;
		}

		const prunedCount = await pruneExpiredScans(cutoffIso);
		const status =
			errors.length === 0
				? "ok"
				: errors.length < sensorsProcessed.length
					? "partial"
					: "error";

		return {
			status,
			startedAt,
			completedAt: now().toISOString(),
			addedCount,
			prunedCount,
			sensorsProcessed,
			errors,
		};
	}

	return {
		isConfigured: () => true,
		getProviderName: () => provider.providerName,

		async getSnapshot(): Promise<SentinelSnapshotResponse> {
			const nowDate = now();
			const generatedAt = nowDate.toISOString();
			const cutoffIso = new Date(
				nowDate.getTime() - SENTINEL_RETENTION_DAYS * DAY_MS,
			).toISOString();

			const [rows, states] = await Promise.all([
				repository.listRecentScans(cutoffIso),
				repository.getAllSourceStates(),
			]);

			const stateBySensor = new Map(states.map((s) => [s.sourceId, s]));
			const s2Scans = rows
				.filter((row) => row.sensor === "sentinel-2")
				.map((row) => toScanContract(row, options.publicMediaBaseUrl));
			const s1Scans = rows
				.filter((row) => row.sensor === "sentinel-1")
				.map((row) => toScanContract(row, options.publicMediaBaseUrl));

			const buildSummary = (
				sensor: SentinelSensor,
				scans: SentinelScan[],
			): SentinelSensorSummary => {
				const state = stateBySensor.get(sensor);
				return {
					sensor,
					syncStatus: resolveSyncStatus(state),
					lastAttemptAt: state?.lastAttemptAt ?? null,
					lastSuccessAt: state?.lastSuccessAt ?? null,
					latestScanId: scans[0]?.id ?? null,
					scans,
				};
			};

			return {
				generatedAt,
				configured: true,
				demoMode: false,
				retentionDays: SENTINEL_RETENTION_DAYS,
				maxCloudCoverPct: SENTINEL_MAX_CLOUD_COVER_PCT,
				freshestSensor: pickFreshestSensor({
					"sentinel-2": s2Scans,
					"sentinel-1": s1Scans,
				}),
				sensors: {
					"sentinel-2": buildSummary("sentinel-2", s2Scans),
					"sentinel-1": buildSummary("sentinel-1", s1Scans),
				},
			};
		},

		async getScanImage(id: string): Promise<SentinelImageContent | null> {
			const row = await repository.findScanById(id);
			if (!row) {
				return null;
			}
			const object = await storage.get(row.r2Key);
			if (!object) {
				return null;
			}
			return {
				body: object.body,
				contentType: object.contentType ?? row.contentType,
				size: object.size,
				etag: object.etag,
			};
		},

		async runScheduledSync(): Promise<SentinelSyncResponse | null> {
			return syncSensors({
				force: false,
				maxNewPerSensor: MAX_NEW_SCENES_PER_SENSOR_RUN,
			});
		},

		async refreshDueSourcesIfStale(): Promise<SentinelSyncResponse | null> {
			return syncSensors({
				force: false,
				maxNewPerSensor: MAX_NEW_SCENES_PER_SENSOR_RUN,
			});
		},

		async runManualSync(): Promise<SentinelSyncResponse> {
			const result = await syncSensors({
				force: true,
				maxNewPerSensor: MAX_NEW_SCENES_PER_SENSOR_RUN,
			});
			if (!result) {
				const nowIso = now().toISOString();
				return {
					status: "ok",
					startedAt: nowIso,
					completedAt: nowIso,
					addedCount: 0,
					prunedCount: 0,
					sensorsProcessed: [],
					errors: [],
				};
			}
			return result;
		},
	};
}

export type SentinelService = ReturnType<typeof createSentinelService>;
