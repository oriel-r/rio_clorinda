import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import { getMarkerTypeMeta } from "@/features/markers/marker-types";
import type { MarkerResponse } from "../../../../shared/markers";

export interface MarkerDetailDrawerProps {
	marker: MarkerResponse | null;
	onClose: () => void;
	onDelete: (id: string) => void;
	isDeleting?: boolean;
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
	compact = false,
}: MarkerDetailDrawerProps) {
	const [confirming, setConfirming] = useState(false);

	const close = () => {
		setConfirming(false);
		onClose();
	};

	const meta = marker ? getMarkerTypeMeta(marker.type) : null;
	const Icon = meta?.icon;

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
						<DrawerHeader>
							<div className="flex items-center gap-3">
								<span
									className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-white shadow-sm"
									style={{ backgroundColor: meta.colorHex }}
									aria-hidden="true"
								>
									<Icon className="size-6" aria-hidden="true" />
								</span>
								<DrawerTitle>{meta.label}</DrawerTitle>
							</div>
							<DrawerDescription>
								Arrastrá el punto en el mapa para moverlo.
							</DrawerDescription>
						</DrawerHeader>
						<div className="px-4">
							{meta.groupLabel && (
								<span
									className={cn(
										"inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
										meta.badgeClass,
									)}
								>
									{meta.groupLabel}
								</span>
							)}
							<p data-testid="marker-description" className="mt-3 text-sm">
								{marker.description ?? (
									<span className="text-muted-foreground">Sin descripción</span>
								)}
							</p>
							<p className="mt-1 text-xs text-muted-foreground">
								Agregado el {formatMarkerDate(marker.createdAt)}
							</p>
						</div>
						{marker.images.length > 0 && (
							<div className="px-4 pt-3">
								<h3 className="text-sm font-medium">Fotos</h3>
								<ul
									data-testid="marker-images"
									className="mt-2 grid grid-cols-3 gap-2"
								>
									{marker.images.map((image) => (
										<li key={image.id}>
											<a
												href={image.url}
												target="_blank"
												rel="noreferrer"
												className="block touch-manipulation focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
											>
												<img
													src={image.url}
													alt={`Foto del marcador: ${meta.label}`}
													loading="lazy"
													className="aspect-square w-full rounded-xl border border-border object-cover"
												/>
											</a>
										</li>
									))}
								</ul>
							</div>
						)}
						<dl className="grid grid-cols-2 gap-3 px-4 pt-3 text-sm">
							<dt className="text-muted-foreground">Latitud</dt>
							<dd data-testid="marker-lat">{marker.lat.toFixed(6)}</dd>
							<dt className="text-muted-foreground">Longitud</dt>
							<dd data-testid="marker-lng">{marker.lng.toFixed(6)}</dd>
						</dl>
						<div className="flex gap-2 p-4">
							{confirming ? (
								<>
									<Button
										variant="destructive"
										disabled={isDeleting}
										onClick={() => {
											onDelete(marker.id);
											close();
										}}
									>
										Confirmar eliminación
									</Button>
									<Button variant="outline" onClick={() => setConfirming(false)}>
										Cancelar
									</Button>
								</>
							) : (
								<Button variant="destructive" onClick={() => setConfirming(true)}>
									Eliminar
								</Button>
							)}
						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
