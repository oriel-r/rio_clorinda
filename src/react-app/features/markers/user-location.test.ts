import { describe, expect, it, vi } from "vitest";
import {
	getCurrentUserMarkerPosition,
	USER_LOCATION_OPTIONS,
	UserLocationError,
} from "./user-location";

function buildPosition(lng: number, lat: number): GeolocationPosition {
	return {
		coords: {
			latitude: lat,
			longitude: lng,
			accuracy: 5,
			altitude: null,
			altitudeAccuracy: null,
			heading: null,
			speed: null,
		},
		timestamp: 0,
	} as GeolocationPosition;
}

function buildError(code: number): GeolocationPositionError {
	return { code, message: `error ${code}` } as GeolocationPositionError;
}

function fakeGeolocation(
	behavior: (
		success: PositionCallback,
		error: PositionErrorCallback | undefined,
	) => void,
) {
	const getCurrentPosition = vi.fn(
		(success: PositionCallback, error?: PositionErrorCallback) => {
			behavior(success, error);
		},
	);
	return {
		geolocation: { getCurrentPosition } as unknown as Geolocation,
		getCurrentPosition,
	};
}

describe("getCurrentUserMarkerPosition", () => {
	it("resolves the current position inside the marker bounds", async () => {
		const { geolocation, getCurrentPosition } = fakeGeolocation((success) => {
			success(buildPosition(-57.71, -25.29));
		});

		await expect(
			getCurrentUserMarkerPosition(geolocation),
		).resolves.toEqual({ lng: -57.71, lat: -25.29 });
		expect(getCurrentPosition).toHaveBeenCalledWith(
			expect.any(Function),
			expect.any(Function),
			USER_LOCATION_OPTIONS,
		);
		expect(USER_LOCATION_OPTIONS).toEqual({
			enableHighAccuracy: true,
			maximumAge: 0,
			timeout: 10_000,
		});
	});

	it("rejects as unsupported when geolocation is unavailable", async () => {
		await expect(getCurrentUserMarkerPosition(undefined)).rejects.toMatchObject({
			name: "UserLocationError",
			code: "unsupported",
		});
	});

	it.each([
		[1, "permission-denied"],
		[2, "position-unavailable"],
		[3, "timeout"],
	] as const)(
		"maps geolocation error code %s to %s",
		async (code, expectedCode) => {
			const { geolocation } = fakeGeolocation((_success, error) => {
				error?.(buildError(code));
			});

			await expect(
				getCurrentUserMarkerPosition(geolocation),
			).rejects.toBeInstanceOf(UserLocationError);
			await expect(
				getCurrentUserMarkerPosition(geolocation),
			).rejects.toMatchObject({ code: expectedCode });
		},
	);

	it("rejects positions outside the marker bounds", async () => {
		const { geolocation } = fakeGeolocation((success) => {
			success(buildPosition(0, 0));
		});

		await expect(
			getCurrentUserMarkerPosition(geolocation),
		).rejects.toMatchObject({ code: "out-of-bounds" });
	});

	it("rejects non-finite coordinates", async () => {
		const { geolocation } = fakeGeolocation((success) => {
			success(buildPosition(Number.NaN, -25.29));
		});

		await expect(
			getCurrentUserMarkerPosition(geolocation),
		).rejects.toMatchObject({ code: "out-of-bounds" });
	});
});
