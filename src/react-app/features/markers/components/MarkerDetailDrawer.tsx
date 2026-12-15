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
import type { MarkerResponse } from "../../../../shared/markers";

export interface MarkerDetailDrawerProps {
	marker: MarkerResponse | null;
	onClose: () => void;
	onDelete: (id: string) => void;
	isDeleting?: boolean;
	compact?: boolean;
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
				{marker && (
					<>
						<DrawerHeader>
							<DrawerTitle>Marcador</DrawerTitle>
							<DrawerDescription>
								Arrastrá el punto en el mapa para moverlo.
							</DrawerDescription>
						</DrawerHeader>
						<dl className="grid grid-cols-2 gap-3 px-4 text-sm">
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
