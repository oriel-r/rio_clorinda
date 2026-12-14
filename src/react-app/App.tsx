import { HydrometryMapOverlay } from "@/features/hydrometry";
import { MapView } from "@/features/map";
import { MarkersMapOverlay } from "@/features/markers";

export function App() {
	return (
		<main className="relative h-dvh w-full overflow-hidden bg-background text-foreground">
			<h1 className="sr-only">
				Monitoreo hidrométrico de Clorinda y ríos Pilcomayo y Paraguay
			</h1>
			<MapView />
			<HydrometryMapOverlay />
			<MarkersMapOverlay />
		</main>
	);
}

export default App;
