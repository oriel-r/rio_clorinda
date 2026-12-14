import IconClose from "~icons/material-symbols/close-rounded";
import IconError from "~icons/material-symbols/error-rounded";
import IconInfo from "~icons/material-symbols/info-rounded";
import IconLink from "~icons/material-symbols/link-rounded";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { FloodStatusIcon } from "@/features/hydrometry/components/FloodStatusIcon";
import {
	formatInstant,
	formatMeters,
	formatMetersValue,
	formatObservationTime,
	formatRawReading,
	formatSignedMeters,
} from "@/features/hydrometry/hydrometry.format";
import {
	AGENCY_LABELS,
	COUNTRY_LABELS,
	FLOOD_STATUS_META,
	RIVER_LABELS,
	SCALE_SYSTEM_LABELS,
	SYNC_STATUS_META,
} from "@/features/hydrometry/hydrometry.labels";
import { cn } from "@/lib/utils";
import {
	getStationCatalogEntry,
	type HydrometryStationSnapshot,
} from "../../../../shared/api";

export interface StationDetailDrawerProps {
	station: HydrometryStationSnapshot | null;
	proxySourceStationName?: string | null;
	onClose: () => void;
}

export function StationDetailDrawer({
	station,
	proxySourceStationName,
	onClose,
}: StationDetailDrawerProps) {
	const catalogEntry = station ? getStationCatalogEntry(station.id) : undefined;
	const reading = station?.reading ?? null;
	const floodStatus = reading?.floodStatus ?? "unknown";
	const floodMeta = FLOOD_STATUS_META[floodStatus];
	const syncMeta = station ? SYNC_STATUS_META[station.syncStatus] : null;

	const lowWaterLevelMeters =
		reading?.lowWaterLevelMeters ?? catalogEntry?.lowWaterLevelMeters ?? null;
	const alertLevelMeters =
		reading?.alertLevelMeters ?? catalogEntry?.alertLevelMeters ?? null;
	const evacuationLevelMeters =
		reading?.evacuationLevelMeters ??
		catalogEntry?.evacuationLevelMeters ??
		null;

	return (
		<Drawer
			open={station !== null}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			swipeDirection="right"
			modal={true}
		>
			<DrawerContent className="flex flex-col gap-0 sm:max-w-md">
				{station && (
					<>
						<DrawerHeader className="flex flex-row items-start justify-between gap-3 border-b border-border p-4">
							<div className="min-w-0 flex-1 space-y-1">
								<DrawerTitle className="text-base font-semibold text-balance text-foreground">
									{station.name}
								</DrawerTitle>
								<DrawerDescription className="text-xs text-muted-foreground">
									{RIVER_LABELS[station.river]} ·{" "}
									{COUNTRY_LABELS[station.country]} ·{" "}
									{AGENCY_LABELS[station.agency]}
								</DrawerDescription>
							</div>
							<DrawerClose
								render={
									<Button
										type="button"
										variant="ghost"
										size="icon"
										aria-label="Cerrar detalle de estación"
										className="size-11 shrink-0 rounded-xl"
									/>
								}
							>
								<IconClose className="size-5" aria-hidden="true" />
							</DrawerClose>
						</DrawerHeader>

						<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
							<div className="flex flex-wrap items-center gap-2">
								<span
									className={cn(
										"inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
										floodMeta.badgeClass,
									)}
								>
									<FloodStatusIcon
										status={floodStatus}
										className="size-3.5 shrink-0"
									/>
									<span>{floodMeta.label}</span>
								</span>

								{syncMeta && (
									<span
										className={cn(
											"inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium",
											syncMeta.badgeClass,
										)}
									>
										{syncMeta.label}
									</span>
								)}

								{station.isProxied && (
									<span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
										<IconLink
											className="size-3.5 shrink-0"
											aria-hidden="true"
										/>
										<span>Referencia correlacionada</span>
									</span>
								)}
							</div>

							{station.isProxied && station.proxyNote && (
								<div
									role="note"
									aria-label="Nota de estación correlacionada"
									className="flex gap-2.5 rounded-xl border border-border bg-muted/50 p-3 text-xs text-foreground"
								>
									<IconInfo
										className="mt-0.5 size-4 shrink-0 text-muted-foreground"
										aria-hidden="true"
									/>
									<div className="min-w-0 space-y-1">
										<p className="font-medium">
											Estación correlacionada (fuente:{" "}
											{proxySourceStationName ?? station.proxySourceStationId})
										</p>
										<p
											lang="en"
											className="wrap-break-word text-muted-foreground"
										>
											{station.proxyNote}
										</p>
									</div>
								</div>
							)}

							<section className="space-y-3">
								<h3 className="text-sm font-semibold text-foreground">
									Lectura actual
								</h3>

								{reading ? (
									<>
										<p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
											{formatMeters(reading.levelMeters)}
										</p>
										<dl className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-3 text-sm tabular-nums">
											<div>
												<dt className="text-xs text-muted-foreground">
													Valor original
												</dt>
												<dd className="font-medium text-foreground">
													{reading.rawUnit === "m" &&
													Number.isFinite(reading.rawValue)
														? `${formatMetersValue(reading.rawValue)} (en metros)`
														: formatRawReading(
																reading.rawValue,
																reading.rawUnit,
															)}
												</dd>
											</div>
											<div>
												<dt className="text-xs text-muted-foreground">
													Sistema de escala
												</dt>
												<dd className="font-medium text-foreground">
													{SCALE_SYSTEM_LABELS[station.scaleSystem]}{" "}
													<span className="block text-[0.6875rem] text-muted-foreground">
														{station.scaleSystem}
													</span>
												</dd>
											</div>
											<div>
												<dt className="text-xs text-muted-foreground">
													Variación diaria
												</dt>
												<dd className="font-medium text-foreground">
													{formatSignedMeters(reading.dailyDeltaMeters)}
												</dd>
											</div>
											<div>
												<dt className="text-xs text-muted-foreground">
													Margen de alerta
												</dt>
												<dd className="font-medium text-foreground">
													{formatSignedMeters(
														reading.alertMarginMeters,
														"No definido",
													)}
												</dd>
											</div>
											<div>
												<dt className="text-xs text-muted-foreground">
													Observado
												</dt>
												<dd className="font-medium text-foreground">
													<time dateTime={reading.observedAt}>
														{formatObservationTime(
															reading.observedAt,
															reading.timePrecision,
														)}
													</time>
												</dd>
											</div>
											<div>
												<dt className="text-xs text-muted-foreground">
													Sincronizado
												</dt>
												<dd className="font-medium text-foreground">
													<time dateTime={reading.fetchedAt}>
														{formatInstant(reading.fetchedAt)}
													</time>
												</dd>
											</div>
										</dl>
									</>
								) : (
									<div
										role="status"
										className="space-y-2 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
									>
										<p>
											Sin lectura disponible aún (estado:{" "}
											{syncMeta?.label ?? station.syncStatus}).
										</p>
										<p>
											Sistema de escala:{" "}
											<span className="font-medium text-foreground">
												{SCALE_SYSTEM_LABELS[station.scaleSystem]} (
												{station.scaleSystem})
											</span>
										</p>
									</div>
								)}
							</section>

							<section className="space-y-2">
								<h3 className="text-sm font-semibold text-foreground">
									Niveles de referencia oficiales
								</h3>
								<dl className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
									<div className="rounded-xl border border-border bg-card p-2.5">
										<dt className="text-muted-foreground">Aguas bajas</dt>
										<dd className="mt-1 font-semibold text-foreground">
											{formatMeters(lowWaterLevelMeters, "—")}
										</dd>
									</div>
									<div className="rounded-xl border border-border bg-card p-2.5">
										<dt className="text-muted-foreground">Alerta</dt>
										<dd className="mt-1 font-semibold text-foreground">
											{formatMeters(alertLevelMeters, "—")}
										</dd>
									</div>
									<div className="rounded-xl border border-border bg-card p-2.5">
										<dt className="text-muted-foreground">Evacuación</dt>
										<dd className="mt-1 font-semibold text-foreground">
											{formatMeters(evacuationLevelMeters, "—")}
										</dd>
									</div>
								</dl>
							</section>

							{station.lastError && (
								<div
									role="status"
									className="flex gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive dark:text-red-200"
								>
									<IconError
										className="mt-0.5 size-4 shrink-0"
										aria-hidden="true"
									/>
									<p className="min-w-0 wrap-break-word">{station.lastError}</p>
								</div>
							)}
						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
