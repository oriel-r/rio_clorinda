import { useState } from "react";
import IconAutorenew from "~icons/material-symbols/autorenew-rounded";
import IconCheckCircle from "~icons/material-symbols/check-circle-rounded";
import IconDelete from "~icons/material-symbols/delete-rounded";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { DirectionsButton } from "@/features/map/components/DirectionsButton";
import { cn } from "@/lib/utils";
import { getMarkerTypeMeta } from "@/features/markers/marker-types";
import type { MarkerResponse, MarkerStatus } from "../../../../shared/markers";

export interface MarkerDetailDrawerProps {
	marker: MarkerResponse | null;
	onClose: () => void;
	onDelete: (id: string) => void;
	isDeleting?: boolean;
	onStatusChange?: (id: string, status: MarkerStatus) => void;
	isUpdatingStatus?: boolean;
	statusError?: string | null;
	compact?: boolean;
}

function formatMarkerDate(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	return date.toLocaleString("es-AR", {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	});
}

export function MarkerDetailDrawer({
	marker,
	onClose,
	onDelete,
	isDeleting = false,
	onStatusChange,
	isUpdatingStatus = false,
	statusError = null,
	compact = false,
}: MarkerDetailDrawerProps) {
	const [confirming, setConfirming] = useState(false);
	const [activeIndex, setActiveIndex] = useState(0);

	const [prevMarkerId, setPrevMarkerId] = useState(marker?.id ?? null);
	if (prevMarkerId !== (marker?.id ?? null)) {
		setPrevMarkerId(marker?.id ?? null);
		setConfirming(false);
		setActiveIndex(0);
	}

	const close = () => {
		setConfirming(false);
		onClose();
	};

	const meta = marker ? getMarkerTypeMeta(marker.type) : null;
	const Icon = meta?.icon;
	const description = marker?.description?.trim() ? marker.description : null;
	const isHazard = meta?.group === "hazard";
	const showStatusActions = Boolean(onStatusChange) && isHazard;
	const imageCount = marker?.images.length ?? 0;

	const handleCarouselScroll = (event: React.UIEvent<HTMLUListElement>) => {
		const list = event.currentTarget;
		if (list.clientWidth === 0) {
			return;
		}
		const index = Math.min(
			imageCount - 1,
			Math.max(0, Math.round(list.scrollLeft / list.clientWidth)),
		);
		setActiveIndex(index);
	};

	const trashButton = marker && meta && (
		<Button
			type="button"
			variant="ghost"
			size="icon-lg"
			aria-label="Eliminar"
			aria-expanded={confirming}
			disabled={isDeleting || isUpdatingStatus}
			onClick={() => setConfirming(true)}
			className={cn(
				"min-h-11 min-w-11 touch-manipulation rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive",
				imageCount > 0 &&
					"absolute top-2 right-2 z-10 bg-background/90 shadow-sm backdrop-blur-sm",
			)}
		>
			<IconDelete className="size-5" aria-hidden="true" />
		</Button>
	);

	return (
		<Drawer
			open={marker !== null}
			onOpenChange={(open) => {
				if (!open) {
					close();
				}
			}}
			swipeDirection={compact ? "down" : "right"}
			showSwipeHandle={compact}
			modal={true}
		>
			<DrawerContent
				className={cn("flex flex-col gap-0", compact ? "max-w-none" : "sm:max-w-md")}
			>
				{marker && meta && Icon && (
					<>
						<DrawerHeader className="sr-only">
							<DrawerTitle>{meta.label}</DrawerTitle>
							<DrawerDescription>
								Arrastrá el punto en el mapa para moverlo.
							</DrawerDescription>
						</DrawerHeader>
						{imageCount > 0 ? (
							<div className="relative shrink-0">
								{trashButton}
								<ul
									data-testid="marker-images"
									aria-label="Fotos del marcador"
									onScroll={handleCarouselScroll}
									className="flex snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
								>
									{marker.images.map((image, index) => (
										<li
											key={image.id}
											className="aspect-[4/3] w-full shrink-0 snap-center"
										>
											<a
												href={image.url}
												target="_blank"
												rel="noreferrer"
												className="block h-full w-full touch-manipulation focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
											>
												<img
													src={image.url}
													alt={`Foto del marcador: ${meta.label}`}
													loading={index === 0 ? "eager" : "lazy"}
													decoding="async"
													className="h-full w-full object-cover"
												/>
											</a>
										</li>
									))}
								</ul>
								{imageCount > 1 && (
									<>
										<div
											aria-hidden="true"
											className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5"
										>
											{marker.images.map((image, index) => (
												<span
													key={image.id}
													className={cn(
														"size-1.5 rounded-full bg-white shadow-sm transition-all",
														index === activeIndex
															? "w-4 bg-white"
															: "bg-white/50",
													)}
												/>
											))}
										</div>
										<span
											aria-hidden="true"
											className="absolute right-2 bottom-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white tabular-nums"
										>
											{activeIndex + 1}/{imageCount}
										</span>
									</>
								)}
							</div>
						) : null}
						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
							<div className="flex flex-wrap items-center gap-2">
								<span
									className={cn(
										"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
										meta.badgeClass,
									)}
								>
									<Icon className="size-3.5 shrink-0" aria-hidden="true" />
									{meta.label}
								</span>
								{meta.groupLabel && (
									<span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
										{meta.groupLabel}
									</span>
								)}
								{marker.status === "resolved" && (
									<span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100">
										<IconCheckCircle
											className="size-3.5 shrink-0"
											aria-hidden="true"
										/>
										Solucionado
									</span>
								)}
								{imageCount === 0 && trashButton}
							</div>
							{description && (
								<p data-testid="marker-description" className="mt-3 text-sm">
									{description}
								</p>
							)}
							<p className="mt-2 text-xs text-muted-foreground">
								Agregado el {formatMarkerDate(marker.createdAt)}
							</p>
							<dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
								<dt className="text-muted-foreground">Latitud</dt>
								<dd data-testid="marker-lat">{marker.lat.toFixed(6)}</dd>
								<dt className="text-muted-foreground">Longitud</dt>
								<dd data-testid="marker-lng">{marker.lng.toFixed(6)}</dd>
							</dl>
						</div>
						<div className="shrink-0 p-4 pt-3">
							{statusError && (
								<p
									role="alert"
									className="mb-3 text-sm text-destructive"
								>
									{statusError}
								</p>
							)}
							{confirming ? (
								<div className="flex flex-wrap items-center gap-2">
									<p className="w-full text-sm font-medium">
										¿Eliminar este punto?
									</p>
									<Button
										variant="destructive"
										disabled={isDeleting}
										onClick={() => {
											onDelete(marker.id);
											close();
										}}
										className="min-h-11 flex-1 touch-manipulation"
									>
										Confirmar eliminación
									</Button>
									<Button
										variant="outline"
										onClick={() => setConfirming(false)}
										className="min-h-11 flex-1 touch-manipulation"
									>
										Cancelar
									</Button>
								</div>
							) : (
								<div className="flex flex-col gap-2">
									<DirectionsButton
										destination={{ lat: marker.lat, lng: marker.lng }}
										destinationLabel={meta.label}
									/>
									{showStatusActions && (
										<div
											role="group"
											aria-label="Estado del punto"
											className="flex flex-1 gap-1 rounded-xl border border-border bg-muted p-1"
										>
											<Button
												type="button"
												variant="ghost"
												aria-pressed={marker.status === "active"}
												disabled={isUpdatingStatus}
												onClick={() =>
													onStatusChange?.(marker.id, "active")
												}
												className={cn(
													"min-h-11 flex-1 touch-manipulation rounded-lg text-sm",
													marker.status === "active"
														? "bg-amber-500/20 text-amber-950 shadow-sm hover:bg-amber-500/20 dark:bg-amber-400/25 dark:text-amber-100 dark:hover:bg-amber-400/25"
														: "text-muted-foreground hover:text-foreground",
												)}
											>
												<IconAutorenew
													className="size-5 shrink-0"
													aria-hidden="true"
												/>
												Sigue igual
											</Button>
											<Button
												type="button"
												variant="ghost"
												aria-pressed={marker.status === "resolved"}
												disabled={isUpdatingStatus}
												onClick={() =>
													onStatusChange?.(marker.id, "resolved")
												}
												className={cn(
													"min-h-11 flex-1 touch-manipulation rounded-lg text-sm",
													marker.status === "resolved"
														? "bg-emerald-600 text-white shadow-sm hover:bg-emerald-600 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-500"
														: "text-muted-foreground hover:text-foreground",
												)}
											>
												<IconCheckCircle
													className="size-5 shrink-0"
													aria-hidden="true"
												/>
												Se solucionó
											</Button>
										</div>
									)}
								</div>
							)}
						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
