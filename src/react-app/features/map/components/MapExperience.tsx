import { EvacuationCentersMapOverlay } from "@/features/evacuation-centers/components/EvacuationCentersMapOverlay";
import { HydrometryMapOverlay } from "@/features/hydrometry/components/HydrometryMapOverlay";
import { MapView } from "@/features/map/components/MapView";
import { MarkersMapOverlay } from "@/features/markers/components/MarkersMapOverlay";
import { PumpingStationsMapOverlay } from "@/features/pumping-stations/components/PumpingStationsMapOverlay";
import { RoadClosuresMapOverlay } from "@/features/road-closures/components/RoadClosuresMapOverlay";

// Everything that needs MapLibre lives behind this boundary so the app
// shell can paint (and its URL stay cacheable across deploys) while the
// map chunk — MapLibre, PMTiles and every overlay — streams in.
export function MapExperience() {
	return (
		<>
			<MapView />
			<HydrometryMapOverlay />
			<PumpingStationsMapOverlay />
			<EvacuationCentersMapOverlay />
			<MarkersMapOverlay />
			<RoadClosuresMapOverlay />
		</>
	);
}

export default MapExperience;
