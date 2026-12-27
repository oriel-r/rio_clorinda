import { describe, expect, it } from "vitest";
import {
	boundsToImageCoordinates,
	pickFreshestSensor,
	SENTINEL_AOI_BOUNDS,
	sentinelScanIdParamSchema,
	sentinelSnapshotResponseSchema,
} from "./sentinel";

describe("sentinel shared contracts", () => {
	it("converts [west, south, east, north] bounds to clockwise MapLibre image coordinates", () => {
		expect(boundsToImageCoordinates(SENTINEL_AOI_BOUNDS)).toEqual([
			[-57.86, -25.16],
			[-57.52, -25.16],
			[-57.52, -25.4],
			[-57.86, -25.4],
		]);
	});

	it("picks the freshest sensor and prefers sentinel-2 on ties", () => {
		expect(pickFreshestSensor({ "sentinel-2": [], "sentinel-1": [] })).toBeNull();
		expect(
			pickFreshestSensor({
				"sentinel-2": [{ capturedAt: "2026-12-18T13:00:00.000Z" }],
				"sentinel-1": [{ capturedAt: "2026-12-19T09:00:00.000Z" }],
			}),
		).toBe("sentinel-1");
		expect(
			pickFreshestSensor({
				"sentinel-2": [{ capturedAt: "2026-12-19T09:00:00.000Z" }],
				"sentinel-1": [{ capturedAt: "2026-12-19T09:00:00.000Z" }],
			}),
		).toBe("sentinel-2");
		expect(
			pickFreshestSensor({
				"sentinel-2": [],
				"sentinel-1": [{ capturedAt: "2026-12-17T09:00:00.000Z" }],
			}),
		).toBe("sentinel-1");
	});

	it("validates scan IDs and full snapshot payloads", () => {
		expect(sentinelScanIdParamSchema.safeParse({ id: "s2-20261219T135111Z" }).success).toBe(true);
		expect(sentinelScanIdParamSchema.safeParse({ id: "../evil" }).success).toBe(false);
		expect(
			sentinelSnapshotResponseSchema.safeParse({
				generatedAt: "2026-12-20T12:00:00.000Z",
				configured: false,
				demoMode: true,
				retentionDays: 60,
				maxCloudCoverPct: 35,
				freshestSensor: "sentinel-1",
				sensors: {
					"sentinel-2": {
						sensor: "sentinel-2",
						syncStatus: "unconfigured",
						lastAttemptAt: null,
						lastSuccessAt: null,
						latestScanId: null,
						scans: [],
					},
					"sentinel-1": {
						sensor: "sentinel-1",
						syncStatus: "unconfigured",
						lastAttemptAt: null,
						lastSuccessAt: null,
						latestScanId: "demo-s1-1",
						scans: [
							{
								id: "demo-s1-1",
								sensor: "sentinel-1",
								sceneId: "DEMO_S1_1",
								capturedAt: "2026-12-19T12:00:00.000Z",
								cloudCoverPct: null,
								imageUrl: "/api/sentinel/scans/demo-s1-1/image",
								width: 240,
								height: 188,
								bounds: [...SENTINEL_AOI_BOUNDS],
								isDemo: true,
							},
						],
					},
				},
			}).success,
		).toBe(true);
	});
});
