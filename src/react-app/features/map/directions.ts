export interface LatLngPosition {
	readonly lat: number;
	readonly lng: number;
}

export type TravelMode = "driving" | "walking" | "bicycling" | "transit";

export interface GoogleMapsDirectionsUrlOptions {
	readonly destination: LatLngPosition;
	readonly origin?: LatLngPosition;
	readonly travelMode?: TravelMode;
}

function assertValidPosition(position: LatLngPosition, label: string): void {
	if (
		!Number.isFinite(position.lat) ||
		position.lat < -90 ||
		position.lat > 90 ||
		!Number.isFinite(position.lng) ||
		position.lng < -180 ||
		position.lng > 180
	) {
		throw new RangeError(`Invalid ${label} coordinates`);
	}
}

function formatPosition(position: LatLngPosition): string {
	return `${position.lat.toFixed(6)},${position.lng.toFixed(6)}`;
}

export function buildGoogleMapsDirectionsUrl({
	destination,
	origin,
	travelMode = "driving",
}: GoogleMapsDirectionsUrlOptions): string {
	assertValidPosition(destination, "destination");
	if (origin) {
		assertValidPosition(origin, "origin");
	}

	const originParam = origin ? `&origin=${formatPosition(origin)}` : "";
	return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${formatPosition(destination)}&travelmode=${travelMode}`;
}

export type DirectionsWindow = Pick<Window, "open" | "location">;

export function openDirectionsUrl(
	url: string,
	opener: DirectionsWindow = window,
): void {
	const opened = opener.open(url, "_blank");
	if (!opened) {
		opener.location.assign(url);
		return;
	}
	opened.opener = null;
}
