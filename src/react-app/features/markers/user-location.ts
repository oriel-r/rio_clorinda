import {
	getCurrentUserPosition,
	UserLocationError,
	type UserLocationErrorCode,
	type UserPosition,
} from "@/features/map/user-location";
import {
	MARKER_BOUNDS,
	type MarkerPosition,
} from "../../../shared/markers";

export { USER_LOCATION_OPTIONS, UserLocationError } from "@/features/map/user-location";
export type { UserLocationErrorCode, UserPosition };

const MARKER_LOCATION_ERROR_MESSAGES: Record<UserLocationErrorCode, string> = {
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
	return getCurrentUserPosition(geolocation)
		.then((position: UserPosition) => {
			if (!isWithinMarkerBounds(position)) {
				throw new UserLocationError(
					"out-of-bounds",
					MARKER_LOCATION_ERROR_MESSAGES["out-of-bounds"],
				);
			}
			return position;
		})
		.catch((error: unknown) => {
			if (error instanceof UserLocationError) {
				throw new UserLocationError(
					error.code,
					MARKER_LOCATION_ERROR_MESSAGES[error.code],
				);
			}
			throw error;
		});
}
