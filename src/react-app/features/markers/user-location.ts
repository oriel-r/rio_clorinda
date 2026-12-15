import {
	MARKER_BOUNDS,
	type MarkerPosition,
} from "../../../shared/markers";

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

const USER_LOCATION_ERROR_MESSAGES: Record<UserLocationErrorCode, string> = {
	unsupported:
		"Este dispositivo no puede obtener tu ubicación. Tocá el mapa para ubicar el marcador.",
	"permission-denied":
		"Permiso de ubicación denegado. Tocá el mapa para ubicar el marcador.",
	"position-unavailable":
		"No se pudo obtener tu ubicación. Tocá el mapa para ubicar el marcador.",
	timeout:
		"Tardó demasiado obtener tu ubicación. Tocá el mapa para ubicar el marcador.",
	"out-of-bounds":
		"Tu ubicación está fuera de la zona del mapa. Tocá el mapa dentro de la zona para ubicar el marcador.",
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

function isWithinMarkerBounds(position: MarkerPosition): boolean {
	return (
		Number.isFinite(position.lng) &&
		Number.isFinite(position.lat) &&
		position.lng >= MARKER_BOUNDS.minLng &&
		position.lng <= MARKER_BOUNDS.maxLng &&
		position.lat >= MARKER_BOUNDS.minLat &&
		position.lat <= MARKER_BOUNDS.maxLat
	);
}

export function getCurrentUserMarkerPosition(
	geolocation: Geolocation | undefined = typeof navigator !== "undefined"
		? navigator.geolocation
		: undefined,
): Promise<MarkerPosition> {
	if (!geolocation) {
		return Promise.reject(
			new UserLocationError(
				"unsupported",
				USER_LOCATION_ERROR_MESSAGES.unsupported,
			),
		);
	}

	return new Promise<MarkerPosition>((resolve, reject) => {
		geolocation.getCurrentPosition(
			(position) => {
				const candidate: MarkerPosition = {
					lng: position.coords.longitude,
					lat: position.coords.latitude,
				};
				if (!isWithinMarkerBounds(candidate)) {
					reject(
						new UserLocationError(
							"out-of-bounds",
							USER_LOCATION_ERROR_MESSAGES["out-of-bounds"],
						),
					);
					return;
				}
				resolve(candidate);
			},
			(error) => reject(toUserLocationError(error)),
			USER_LOCATION_OPTIONS,
		);
	});
}
