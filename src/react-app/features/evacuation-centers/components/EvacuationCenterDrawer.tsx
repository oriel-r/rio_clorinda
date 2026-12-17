import IconNightShelter from "~icons/material-symbols/night-shelter-rounded";
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { DirectionsButton } from "@/features/map/components/DirectionsButton";
import { cn } from "@/lib/utils";
import type { EvacuationCenterResponse } from "../../../../shared/evacuation-centers";

export interface EvacuationCenterDrawerProps {
	center: EvacuationCenterResponse | null;
	onClose: () => void;
	compact?: boolean;
}

export function EvacuationCenterDrawer({
	center,
	onClose,
	compact = false,
}: EvacuationCenterDrawerProps) {
	return (
		<Drawer
			open={center !== null}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			swipeDirection={compact ? "down" : "right"}
			showSwipeHandle={compact}
			modal={true}
		>
			<DrawerContent
				className={cn("flex flex-col gap-0", compact ? "max-w-none" : "sm:max-w-md")}
			>
				{center && (
					<>
						<DrawerHeader className="sr-only">
							<DrawerTitle>{center.name}</DrawerTitle>
							<DrawerDescription>
								Información del centro de evacuados.
							</DrawerDescription>
						</DrawerHeader>
						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
							<div className="flex items-start gap-3">
								<span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
									<IconNightShelter className="size-6" aria-hidden="true" />
								</span>
								<div className="min-w-0">
									<p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
										Centro de evacuados
									</p>
									<h2 className="text-base font-semibold">{center.name}</h2>
								</div>
							</div>
						</div>
						<div className="shrink-0 p-4 pt-3">
							<DirectionsButton
								destination={{ lat: center.lat, lng: center.lng }}
								destinationLabel={center.name}
							/>
						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
