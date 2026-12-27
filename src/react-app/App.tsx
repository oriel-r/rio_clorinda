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
			<div className="hidden h-full sm:flex">
				<div className="flex h-full w-(--desktop-rail-width) shrink-0 flex-col items-center gap-3 border-r border-border bg-background/95 py-3">
					<div className="size-12 animate-pulse rounded-2xl bg-muted" />
					<div className="h-px w-8 bg-border/80" />
					<div className="h-14 w-14 animate-pulse rounded-xl bg-muted" />
					<div className="h-14 w-14 animate-pulse rounded-xl bg-muted" />
					<div className="h-14 w-14 animate-pulse rounded-xl bg-muted" />
					<div className="mt-auto h-14 w-14 animate-pulse rounded-xl bg-muted" />
				</div>
				<div className="flex h-full w-(--desktop-drawer-width) shrink-0 flex-col gap-3 border-r border-border bg-background/95 p-4">
					<div className="h-5 w-1/2 animate-pulse rounded bg-muted" />
					<div className="mt-2 h-24 w-full animate-pulse rounded-2xl bg-surface-tint" />
					<div className="h-16 w-full animate-pulse rounded-2xl bg-surface-tint" />
					<div className="h-16 w-full animate-pulse rounded-2xl bg-surface-tint" />
				</div>
			</div>
			<div className="absolute top-3 left-3 w-64 max-w-[70vw] animate-pulse rounded-2xl bg-surface-tint p-4 sm:hidden">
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
