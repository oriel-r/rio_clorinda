import { describe, expect, it, vi } from "vitest";
import {
	buildGoogleMapsDirectionsUrl,
	openDirectionsUrl,
	type DirectionsWindow,
} from "./directions";

describe("buildGoogleMapsDirectionsUrl", () => {
	it("builds a driving directions URL with origin and destination", () => {
		expect(
			buildGoogleMapsDirectionsUrl({
				destination: { lat: -25.28, lng: -57.7 },
				origin: { lat: -25.29, lng: -57.71 },
			}),
		).toBe(
			"https://www.google.com/maps/dir/?api=1&origin=-25.290000,-57.710000&destination=-25.280000,-57.700000&travelmode=driving",
		);
	});

	it("omits the origin when the current position is unavailable", () => {
		expect(
			buildGoogleMapsDirectionsUrl({
				destination: { lat: -25.28, lng: -57.7 },
			}),
		).toBe(
			"https://www.google.com/maps/dir/?api=1&destination=-25.280000,-57.700000&travelmode=driving",
		);
	});

	it("supports a custom travel mode", () => {
		expect(
			buildGoogleMapsDirectionsUrl({
				destination: { lat: -25.28, lng: -57.7 },
				travelMode: "walking",
			}),
		).toContain("&travelmode=walking");
	});

	it.each([
		[{ lat: Number.NaN, lng: -57.7 }],
		[{ lat: Number.POSITIVE_INFINITY, lng: -57.7 }],
		[{ lat: -91, lng: -57.7 }],
		[{ lat: -25.28, lng: 181 }],
	] as const)("rejects invalid destination coordinates %o", (destination) => {
		expect(() => buildGoogleMapsDirectionsUrl({ destination })).toThrow(
			RangeError,
		);
	});

	it("rejects invalid origin coordinates", () => {
		expect(() =>
			buildGoogleMapsDirectionsUrl({
				destination: { lat: -25.28, lng: -57.7 },
				origin: { lat: -25.29, lng: Number.NaN },
			}),
		).toThrow(RangeError);
	});
});

describe("openDirectionsUrl", () => {
	it("opens the URL in a new tab and severs the opener reference", () => {
		const opened = {} as Window;
		const open = vi.fn(() => opened);
		const assign = vi.fn();
		const opener = { open, location: { assign } } as unknown as DirectionsWindow;

		openDirectionsUrl("https://www.google.com/maps/dir/?api=1", opener);

		expect(open).toHaveBeenCalledWith(
			"https://www.google.com/maps/dir/?api=1",
			"_blank",
		);
		expect(opened.opener).toBeNull();
		expect(assign).not.toHaveBeenCalled();
	});

	it("falls back to same-tab navigation when the popup is blocked", () => {
		const assign = vi.fn();
		const opener = {
			open: vi.fn(() => null),
			location: { assign },
		} as unknown as DirectionsWindow;

		openDirectionsUrl("https://www.google.com/maps/dir/?api=1", opener);

		expect(assign).toHaveBeenCalledWith(
			"https://www.google.com/maps/dir/?api=1",
		);
	});
});
