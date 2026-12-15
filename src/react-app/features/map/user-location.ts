export interface UserPosition {
	readonly lng: number;
	readonly lat: number;
}

export type UserLocationErrorCode =
	| "unsupported"
	| "permission-denied"
	| "position-unavailable"
	| "timeout"
	| "out-of-bounds";

export class UserLocationError extends Error {
	readonly code: UserLocationErrorCode;

	constructor(code: UserLocationErrorCode, message: string) {
		super(message);
		this.name = "UserLocationError";
		this.code = code;
	}
}

export const USER_LOCATION_OPTIONS: PositionOptions = {
	enableHighAccuracy: true,
	maximumAge: 0,
	timeout: 10_000,
};

const USER_LOCATION_ERROR_MESSAGES: Record<
	Exclude<UserLocationErrorCode, "out-of-bounds">,
	string
> = {
	unsupported: "Este dispositivo no puede obtener tu ubicación.",
	"permission-denied": "Permiso de ubicación denegado.",
	"position-unavailable": "No se pudo obtener tu ubicación.",
	timeout: "Tardó demasiado obtener tu ubicación.",
};

const GEOLOCATION_PERMISSION_DENIED = 1;
const GEOLOCATION_TIMEOUT = 3;

function toUserLocationError(error: GeolocationPositionError): UserLocationError {
	switch (error.code) {
		case GEOLOCATION_PERMISSION_DENIED:
			return new UserLocationError(
				"permission-denied",
				USER_LOCATION_ERROR_MESSAGES["permission-denied"],
			);
		case GEOLOCATION_TIMEOUT:
			return new UserLocationError(
				"timeout",
				USER_LOCATION_ERROR_MESSAGES.timeout,
			);
		default:
			return new UserLocationError(
				"position-unavailable",
				USER_LOCATION_ERROR_MESSAGES["position-unavailable"],
			);
	}
}

export function getCurrentUserPosition(
	geolocation: Geolocation | undefined = typeof navigator !== "undefined"
		? navigator.geolocation
		: undefined,
): Promise<UserPosition> {
	if (!geolocation) {
		return Promise.reject(
			new UserLocationError(
				"unsupported",
				USER_LOCATION_ERROR_MESSAGES.unsupported,
			),
		);
	}

	return new Promise<UserPosition>((resolve, reject) => {
		geolocation.getCurrentPosition(
			(position) => {
				resolve({
					lng: position.coords.longitude,
					lat: position.coords.latitude,
				});
			},
			(error) => reject(toUserLocationError(error)),
			USER_LOCATION_OPTIONS,
		);
	});
}
