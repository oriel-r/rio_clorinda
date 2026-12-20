import { Suspense } from "react";
import {
	NotificationsBridge,
	PushPermissionBanner,
	RiverNotificationToast,
} from "@/features/notifications";
import { PWAInstallBanner } from "@/features/pwa/components/PWAInstallBanner";
import { PWAUpdatePrompt } from "@/features/pwa/components/PWAUpdatePrompt";
import { lazyWithChunkRecovery } from "@/features/pwa/pwa-chunk-recovery";

const MapExperience = lazyWithChunkRecovery(
	() => import("@/features/map/components/MapExperience"),
);

function MapLoadingFallback() {
	return (
		<div
			role="status"
			aria-label="Cargando mapa y niveles del río"
			aria-busy="true"
			className="absolute inset-0 bg-muted/40"
		>
			<span className="sr-only">Cargando mapa y niveles del río…</span>
			<div className="absolute top-3 left-3 w-64 max-w-[70vw] animate-pulse rounded-2xl bg-surface-tint p-4">
				<div className="h-4 w-2/3 rounded bg-muted" />
				<div className="mt-3 h-3 w-full rounded bg-muted" />
				<div className="mt-2 h-3 w-5/6 rounded bg-muted" />
				<div className="mt-2 h-3 w-4/6 rounded bg-muted" />
			</div>
		</div>
	);
}

export function App() {
	return (
		<main className="relative h-dvh w-full overflow-hidden bg-background text-foreground">
			<h1 className="sr-only">
				Monitoreo hidrométrico de Clorinda y ríos Pilcomayo y Paraguay
			</h1>
			<Suspense fallback={<MapLoadingFallback />}>
				<MapExperience />
			</Suspense>
			<NotificationsBridge />
			<RiverNotificationToast />
			<PushPermissionBanner />
			<PWAInstallBanner />
			<PWAUpdatePrompt />
		</main>
	);
}

export default App;
