import IconWaterPump from "~icons/material-symbols/water-pump-rounded";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { DirectionsButton } from "@/features/map/components/DirectionsButton";
import {
	PUMPING_STATION_STATUS_META,
	PUMPING_STATION_STATUS_OPTIONS,
} from "@/features/pumping-stations/pumping-station-status";
import { cn } from "@/lib/utils";
import type {
	PumpingStationResponse,
	PumpingStationStatus,
} from "../../../../shared/pumping-stations";

export interface PumpingStationDrawerProps {
	station: PumpingStationResponse | null;
	onClose: () => void;
	onStatusChange: (id: string, status: PumpingStationStatus) => void;
	isUpdatingStatus?: boolean;
	statusError?: string | null;
	compact?: boolean;
}

function formatUpdatedAt(iso: string | null): string {
	if (!iso) {
		return "Sin actualizaciones todavía";
	}
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return "Sin actualizaciones todavía";
	}
	return `Actualizado el ${date.toLocaleString("es-AR", {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	})}`;
}

export function PumpingStationDrawer({
	station,
	onClose,
	onStatusChange,
	isUpdatingStatus = false,
	statusError = null,
	compact = false,
}: PumpingStationDrawerProps) {
	const meta = station ? PUMPING_STATION_STATUS_META[station.status] : null;

	return (
		<Drawer
			open={station !== null}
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
				{station && meta && (
					<>
						<DrawerHeader className="sr-only">
							<DrawerTitle>{station.name}</DrawerTitle>
							<DrawerDescription>
								Estado actual de la estación de bombeo.
							</DrawerDescription>
						</DrawerHeader>
						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
							<div className="flex items-start gap-3">
								<span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-cyan-700 text-white">
									<IconWaterPump className="size-6" aria-hidden="true" />
								</span>
								<div className="min-w-0">
									<h2 className="text-base font-semibold">{station.name}</h2>
									<p className="text-xs text-muted-foreground">
										{formatUpdatedAt(station.statusUpdatedAt)}
									</p>
								</div>
							</div>
							<span
								data-testid="pumping-station-status-badge"
								className={cn(
									"mt-3 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
									meta.badgeClass,
								)}
							>
								<span
									className="size-2.5 rounded-full"
									style={{ backgroundColor: meta.colorHex }}
									aria-hidden="true"
								/>
								{meta.label}
							</span>
						</div>
						<div className="shrink-0 p-4 pt-3">
							{statusError && (
								<p role="alert" className="mb-3 text-sm text-destructive">
									{statusError}
								</p>
							)}
							<div className="flex flex-col gap-2">
								<DirectionsButton
									destination={{ lat: station.lat, lng: station.lng }}
									destinationLabel={station.name}
								/>
								<div
									role="group"
									aria-label="Estado de la estación"
									className="flex gap-1 rounded-xl border border-border bg-muted p-1"
								>
									{PUMPING_STATION_STATUS_OPTIONS.map((option) => {
										const active = station.status === option.id;
										return (
											<Button
												key={option.id}
												type="button"
												variant="ghost"
												aria-pressed={active}
												disabled={isUpdatingStatus}
												onClick={() => onStatusChange(station.id, option.id)}
												className={cn(
													"min-h-11 flex-1 touch-manipulation gap-1.5 rounded-lg px-1 text-sm",
													active
														? "bg-background text-foreground shadow-sm hover:bg-background"
														: "text-muted-foreground hover:text-foreground",
												)}
											>
												<span
													className="size-2.5 shrink-0 rounded-full"
													style={{ backgroundColor: option.colorHex }}
													aria-hidden="true"
												/>
												{option.label}
											</Button>
										);
									})}
								</div>
							</div>
						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
