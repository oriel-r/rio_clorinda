import { useState } from "react";
import IconClose from "~icons/material-symbols/close-rounded";
import IconWaterPump from "~icons/material-symbols/water-pump-rounded";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerClose,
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
	PumpingStationStatusEventResponse,
} from "../../../../shared/pumping-stations";

export const HISTORY_PREVIEW_COUNT = 3;

const SELECTABLE_STATUSES = PUMPING_STATION_STATUS_OPTIONS.filter(
	(option) => option.id !== "unknown",
);

export interface PumpingStationDrawerProps {
	station: PumpingStationResponse | null;
	history: PumpingStationStatusEventResponse[];
	isHistoryLoading?: boolean;
	onClose: () => void;
	onSaveStatus: (
		id: string,
		status: PumpingStationStatus,
		onSaved: () => void,
	) => void;
	isSaving?: boolean;
	saveError?: string | null;
	compact?: boolean;
}

function formatDateTime(iso: string | null): string {
	if (!iso) {
		return "";
	}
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

function StatusDot({ status }: { status: PumpingStationStatus }) {
	return (
		<span
			className="size-2.5 shrink-0 rounded-full"
			style={{ backgroundColor: PUMPING_STATION_STATUS_META[status].colorHex }}
			aria-hidden="true"
		/>
	);
}

export function PumpingStationDrawer({
	station,
	history,
	isHistoryLoading = false,
	onClose,
	onSaveStatus,
	isSaving = false,
	saveError = null,
	compact = false,
}: PumpingStationDrawerProps) {
	const [editing, setEditing] = useState(false);
	const [draftStatus, setDraftStatus] = useState<PumpingStationStatus | null>(
		null,
	);
	const [showAll, setShowAll] = useState(false);
	const [prevStationId, setPrevStationId] = useState(station?.id ?? null);
	if (prevStationId !== (station?.id ?? null)) {
		setPrevStationId(station?.id ?? null);
		setEditing(false);
		setDraftStatus(null);
		setShowAll(false);
	}

	const meta = station ? PUMPING_STATION_STATUS_META[station.status] : null;
	const hiddenCount = Math.max(0, history.length - HISTORY_PREVIEW_COUNT);
	const visibleHistory = showAll ? history : history.slice(0, HISTORY_PREVIEW_COUNT);

	const closeEditor = () => {
		setEditing(false);
		setDraftStatus(null);
	};

	return (
		<Drawer
			open={station !== null}
			onOpenChange={(open) => {
				if (!open) {
					closeEditor();
					onClose();
				}
			}}
			swipeDirection={compact ? "down" : "right"}
			showSwipeHandle={compact}
			modal={true}
		>
			<DrawerContent
				className={cn(
					"flex flex-col gap-0",
					compact
						? "max-w-none"
						: "bg-background/95 shadow-[-4px_0_24px_rgba(0,0,0,0.08)] backdrop-blur-md sm:max-w-md",
				)}
			>
				{station && meta && (
					<>
						<DrawerHeader className="sr-only">
							<DrawerTitle>{station.name}</DrawerTitle>
							<DrawerDescription>
								Estado actual e historial de la estación de bombeo.
							</DrawerDescription>
						</DrawerHeader>
						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
							<div className="flex items-start gap-3">
								<span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-cyan-700 text-white">
									<IconWaterPump className="size-6" aria-hidden="true" />
								</span>
								<div className="min-w-0 flex-1">
									<h2 className="text-base font-semibold">{station.name}</h2>
									<p className="text-xs text-muted-foreground">
										{station.statusUpdatedAt
											? `Actualizado el ${formatDateTime(station.statusUpdatedAt)}`
											: "Sin actualizaciones todavía"}
									</p>
								</div>
								<DrawerClose
									render={
										<Button
											type="button"
											variant="ghost"
											size="icon"
											aria-label="Cerrar estación de bombeo"
											className="size-10 shrink-0 touch-manipulation rounded-xl"
										/>
									}
								>
									<IconClose className="size-5" aria-hidden="true" />
								</DrawerClose>
							</div>
							<span
								data-testid="pumping-station-status-badge"
								className={cn(
									"mt-3 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
									meta.badgeClass,
								)}
							>
								<StatusDot status={station.status} />
								{meta.label}
							</span>

							<section className="mt-4" aria-labelledby="pumping-history-title">
								<h3
									id="pumping-history-title"
									className="text-sm font-semibold"
								>
									Historial
								</h3>
								{isHistoryLoading ? (
									<p className="mt-2 text-sm text-muted-foreground">Cargando…</p>
								) : history.length === 0 ? (
									<p className="mt-2 text-sm text-muted-foreground">
										Todavía no hay registros.
									</p>
								) : (
									<>
										<ul
											data-testid="pumping-station-history"
											className={cn(
												"mt-2 space-y-0.5 rounded-xl bg-surface-tint p-1 text-surface-tint-foreground",
												showAll && "max-h-56 overflow-y-auto overscroll-contain",
											)}
										>
											{visibleHistory.map((event) => (
												<li
													key={event.id}
													className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm"
												>
													<span className="inline-flex items-center gap-2">
														<StatusDot status={event.status} />
														{PUMPING_STATION_STATUS_META[event.status].label}
													</span>
													<time
														dateTime={event.createdAt}
														className="text-xs text-muted-foreground"
													>
														{formatDateTime(event.createdAt)}
													</time>
												</li>
											))}
										</ul>
										{hiddenCount > 0 && (
											<Button
												type="button"
												variant="ghost"
												aria-expanded={showAll}
												onClick={() => setShowAll((current) => !current)}
												className="mt-1 min-h-11 w-full touch-manipulation text-sm text-primary"
											>
												{showAll ? "Ver menos" : `Ver más (${hiddenCount})`}
											</Button>
										)}
									</>
								)}
							</section>
						</div>
						<div className="shrink-0 p-4 pt-3">
							{saveError && (
								<p role="alert" className="mb-3 text-sm text-destructive">
									{saveError}
								</p>
							)}
							{editing ? (
								<div className="flex flex-col gap-2">
									<p className="text-sm font-medium">¿Cuál es el estado actual?</p>
									<div
										role="group"
										aria-label="Nuevo estado"
										className="flex gap-1 rounded-xl bg-muted p-1"
									>
										{SELECTABLE_STATUSES.map((option) => {
											const active = draftStatus === option.id;
											return (
												<Button
													key={option.id}
													type="button"
													variant="ghost"
													aria-pressed={active}
													disabled={isSaving}
													onClick={() => setDraftStatus(option.id)}
													className={cn(
														"min-h-11 flex-1 touch-manipulation gap-1.5 rounded-lg px-1 text-sm",
														active
															? "bg-background text-foreground shadow-sm hover:bg-background"
															: "text-muted-foreground hover:text-foreground",
													)}
												>
													<StatusDot status={option.id} />
													{option.label}
												</Button>
											);
										})}
									</div>
									<div className="flex gap-2">
										<Button
											type="button"
											variant="outline"
											disabled={isSaving}
											onClick={closeEditor}
											className="min-h-11 flex-1 touch-manipulation"
										>
											Cancelar
										</Button>
										<Button
											type="button"
											disabled={isSaving || draftStatus === null}
											onClick={() => {
												if (draftStatus) {
													onSaveStatus(station.id, draftStatus, closeEditor);
												}
											}}
											className="min-h-11 flex-1 touch-manipulation"
										>
											{isSaving ? "Guardando…" : "Guardar"}
										</Button>
									</div>
								</div>
							) : (
								<div className="flex flex-col gap-2">
									<DirectionsButton
										destination={{ lat: station.lat, lng: station.lng }}
										destinationLabel={station.name}
									/>
									<Button
										type="button"
										variant="outline"
										onClick={() => setEditing(true)}
										className="min-h-11 touch-manipulation"
									>
										Actualizar estado
									</Button>
								</div>
							)}
						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
