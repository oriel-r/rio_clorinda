import { useEffect, useRef, useState } from "react";
import IconDirections from "~icons/material-symbols/directions-rounded";
import { Button } from "@/components/ui/button";
import {
	buildGoogleMapsDirectionsUrl,
	openDirectionsUrl,
	type LatLngPosition,
} from "@/features/map/directions";
import { getCurrentUserPosition } from "@/features/map/user-location";

export interface DirectionsButtonProps {
	destination: LatLngPosition;
	destinationLabel: string;
	getOrigin?: () => Promise<LatLngPosition>;
}

export function DirectionsButton({
	destination,
	destinationLabel,
	getOrigin = getCurrentUserPosition,
}: DirectionsButtonProps) {
	const [isLocating, setIsLocating] = useState(false);
	const attemptRef = useRef(0);

	useEffect(() => {
		return () => {
			attemptRef.current += 1;
		};
	}, []);

	const handleClick = async () => {
		if (isLocating) {
			return;
		}
		const attempt = ++attemptRef.current;
		setIsLocating(true);

		let origin: LatLngPosition | undefined;
		try {
			origin = await getOrigin();
		} catch {
			origin = undefined;
		}

		if (attemptRef.current !== attempt) {
			return;
		}

		try {
			let url: string;
			try {
				url = buildGoogleMapsDirectionsUrl({ destination, origin });
			} catch {
				url = buildGoogleMapsDirectionsUrl({ destination });
			}
			openDirectionsUrl(url);
		} catch {
			// Destination coordinates come from validated schemas; ignore if invalid.
		} finally {
			if (attemptRef.current === attempt) {
				setIsLocating(false);
			}
		}
	};

	return (
		<Button
			type="button"
			aria-label={`Cómo llegar a ${destinationLabel}`}
			aria-busy={isLocating || undefined}
			disabled={isLocating}
			onClick={() => {
				void handleClick();
			}}
			className="min-h-11 w-full touch-manipulation text-base"
		>
			<IconDirections className="size-5 shrink-0" aria-hidden="true" />
			{isLocating ? "Obteniendo tu ubicación…" : "Cómo llegar"}
		</Button>
	);
}
