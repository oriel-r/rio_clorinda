import { describe, expect, it } from "vitest";
import { SENTINEL_AOI_BOUNDS } from "../../../shared/sentinel";
import {
	createSentinelLayerDefinition,
	pickSelectedSentinelScan,
} from "./sentinel.layers";

const SCAN_A = {
	id: "s2-new",
	sensor: "sentinel-2" as const,
	sceneId: "S2_NEW",
	capturedAt: "2026-12-20T13:00:00.000Z",
	cloudCoverPct: 8,
	imageUrl: "/api/sentinel/scans/s2-new/image",
	width: 2400,
	height: 1876,
	bounds: [...SENTINEL_AOI_BOUNDS] as [number, number, number, number],
};

const SCAN_B = {
	...SCAN_A,
	id: "s2-old",
	sceneId: "S2_OLD",
	capturedAt: "2026-12-10T13:00:00.000Z",
	imageUrl: "/api/sentinel/scans/s2-old/image",
};

describe("sentinel.layers", () => {
	it("selects the requested scan or falls back to the latest scan", () => {
		expect(pickSelectedSentinelScan([SCAN_A, SCAN_B], "s2-old")?.id).toBe("s2-old");
		expect(pickSelectedSentinelScan([SCAN_A, SCAN_B], "missing")?.id).toBe("s2-new");
		expect(pickSelectedSentinelScan([SCAN_A, SCAN_B], null)?.id).toBe("s2-new");
		expect(pickSelectedSentinelScan([], null)).toBeNull();
	});

	it("builds an image source layer placed below map labels", () => {
		const def = createSentinelLayerDefinition("sentinel-2", SCAN_A, {
			visible: true,
			opacity: 0.72,
		});
		expect(def.slot).toBe("below-labels");
		expect(def.interactive).toBe(false);
		expect(def.opacity).toBe(0.72);
		expect(def.source).toEqual({
			type: "image",
			url: "/api/sentinel/scans/s2-new/image",
			coordinates: [
				[-57.86, -25.16],
				[-57.52, -25.16],
				[-57.52, -25.4],
				[-57.86, -25.4],
			],
		});
	});
});
