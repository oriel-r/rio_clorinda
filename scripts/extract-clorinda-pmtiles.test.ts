import { describe, expect, it } from "vitest";
import {
	buildExtractCommand,
	CLORINDA_EXTRACT_BBOX,
	DEFAULT_MAX_ZOOM,
	formatUtcDateStamp,
	parseExtractArgs,
} from "./extract-clorinda-pmtiles";

describe("extract-clorinda-pmtiles", () => {
	it("parses default options using UTC date stamp", () => {
		const now = new Date(Date.UTC(2026, 11, 13, 18, 0, 0));
		expect(formatUtcDateStamp(now)).toBe("20261213");

		const options = parseExtractArgs([], now);
		expect(options).toEqual({
			date: "20261213",
			out: "clorinda-20261213.pmtiles",
			maxZoom: DEFAULT_MAX_ZOOM,
			dryRun: false,
		});
		expect(DEFAULT_MAX_ZOOM).toBe(14);
	});

	it("parses explicit flags and builds the pmtiles extract command", () => {
		const options = parseExtractArgs([
			"--",
			"--date=20261201",
			"--out",
			"/tmp/out.pmtiles",
			"--maxzoom=14",
			"--dry-run",
		]);

		expect(options).toEqual({
			date: "20261201",
			out: "/tmp/out.pmtiles",
			maxZoom: 14,
			dryRun: true,
		});

		expect(buildExtractCommand(options)).toEqual({
			command: "pmtiles",
			sourceUrl: "https://build.protomaps.com/20261201.pmtiles",
			args: [
				"extract",
				"https://build.protomaps.com/20261201.pmtiles",
				"/tmp/out.pmtiles",
				`--bbox=${CLORINDA_EXTRACT_BBOX}`,
				"--maxzoom=14",
			],
		});
	});

	it("rejects invalid dates, maxzoom values, and unknown flags", () => {
		expect(() => parseExtractArgs(["--date=2026-12-01"])).toThrow(/Invalid --date/);
		expect(() => parseExtractArgs(["--maxzoom=20"])).toThrow(/Invalid --maxzoom/);
		expect(() => parseExtractArgs(["--unknown"])).toThrow(/Unknown CLI argument/);
	});
});
