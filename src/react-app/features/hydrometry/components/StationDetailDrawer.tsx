import IconClose from "~icons/material-symbols/close-rounded";
import IconExpandMore from "~icons/material-symbols/expand-more-rounded";
import IconInfo from "~icons/material-symbols/info-rounded";
import IconLink from "~icons/material-symbols/link-rounded";
import IconWarning from "~icons/material-symbols/warning-rounded";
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
	formatRelativeTime,
	formatSignedMeters,
	normalizeDeltaPeriodHours,
} from "@/features/hydrometry/hydrometry.format";
import {
	AGENCY_LABELS,
	COUNTRY_LABELS,
	FLOOD_STATUS_META,
	QUALITY_WARNING_META,
	RIVER_LABELS,
	SCALE_SYSTEM_LABELS,
	SYNC_STATUS_META,
} from "@/features/hydrometry/hydrometry.labels";
import {
	compareToReferenceLevel,
	getReferenceLevelsForStation,
} from "@/features/hydrometry/river-levels";
import { DirectionsButton } from "@/features/map/components/DirectionsButton";
import { cn } from "@/lib/utils";
import {
	getStationCatalogEntry,
	type HydrometryReferenceLevel,
	type HydrometryStationSnapshot,
} from "../../../../shared/api";

export interface StationDetailDrawerProps {
	station: HydrometryStationSnapshot | null;
	referenceLevels?: readonly HydrometryReferenceLevel[];
	proxySourceStationName?: string | null;
	onClose: () => void;
	compact?: boolean;
}

export function StationDetailDrawer({
	station,
	referenceLevels,
	proxySourceStationName,
	onClose,
	compact = false,
}: StationDetailDrawerProps) {
	const catalogEntry = station ? getStationCatalogEntry(station.id) : undefined;
	const reading = station?.reading ?? null;
	const deltaPeriodHours = normalizeDeltaPeriodHours(reading?.deltaPeriodHours);
	const qualityWarning = reading?.qualityWarning ?? null;
	const qualityMeta = qualityWarning
		? QUALITY_WARNING_META[qualityWarning]
		: null;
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

	const hasProxyNote = Boolean(
		station?.isProxied &&
			(Boolean(station.proxyNote?.trim()) ||
				Boolean(proxySourceStationName ?? station.proxySourceStationId)),
	);

	const referenceMarks = station
		? getReferenceLevelsForStation(referenceLevels, station.id)
		: [];

	const officialLevels = [
		{ label: "Aguas bajas", value: lowWaterLevelMeters },
		{ label: "Alerta", value: alertLevelMeters },
		{ label: "Evacuación", value: evacuationLevelMeters },
	];

	const technicalItems = station
		? [
				...(reading
					? [
							{
								label: "Valor original",
								value: (
									<>
										{reading.rawUnit === "m" &&
										Number.isFinite(reading.rawValue)
											? `${formatMetersValue(reading.rawValue)} (en metros)`
											: formatRawReading(
													reading.rawValue,
													reading.rawUnit,
												)}
									</>
								),
							},
						]
					: []),
				{
					label: "Sistema de escala",
					value: (
						<>
							{SCALE_SYSTEM_LABELS[station.scaleSystem]}{" "}
							<span className="block text-xs text-muted-foreground">
								{station.scaleSystem}
							</span>
						</>
					),
				},
				{
					label: "Organismo",
					value: <>{AGENCY_LABELS[station.agency]}</>,
				},
				...(reading
					? [
							{
								label: "Sincronizado",
								value: (
									<time dateTime={reading.fetchedAt}>
										{formatInstant(reading.fetchedAt)}
										<span className="block text-xs font-normal text-muted-foreground">
											{formatRelativeTime(reading.fetchedAt)}
										</span>
									</time>
								),
							},
						]
					: []),
			]
		: [];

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
				className={cn(
					"flex flex-col gap-0",
					compact
						? "max-w-none"
						: "bg-background/95 shadow-[-4px_0_24px_rgba(0,0,0,0.08)] backdrop-blur-md sm:max-w-md",
				)}
			>
				{station && (
					<>
						<DrawerHeader
							className={cn(
								"flex shrink-0 flex-row items-start justify-between gap-3 px-4 text-left",
								compact
									? "pt-4 pb-2"
									: "border-b border-border/60 pt-[max(0.875rem,env(safe-area-inset-top,0px))] pb-3",
							)}
						>
							<div className="min-w-0 flex-1 space-y-1 text-left">
								<DrawerTitle className="break-words text-base font-semibold text-balance text-foreground">
									{station.name}
								</DrawerTitle>
								<DrawerDescription className="break-words text-xs text-muted-foreground">
									{RIVER_LABELS[station.river]} ·{" "}
									{COUNTRY_LABELS[station.country]}
									{!compact && (
										<>
											{" · "}
											{AGENCY_LABELS[station.agency]}
										</>
									)}
								</DrawerDescription>
							</div>
							<DrawerClose
								render={
									<Button
										type="button"
										variant="ghost"
										size="icon"
										aria-label="Cerrar detalle de estación"
										className="size-11 shrink-0 touch-manipulation rounded-xl"
									/>
								}
							>
								<IconClose className="size-5" aria-hidden="true" />
							</DrawerClose>
						</DrawerHeader>

						<div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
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

								{station.isProxied && (!compact || !hasProxyNote) && (
									<span className="inline-flex items-center gap-1 rounded-full bg-surface-tint px-2.5 py-0.5 text-xs font-medium text-surface-tint-foreground">
										<IconLink
											className="size-3.5 shrink-0"
											aria-hidden="true"
										/>
										<span>Referencia correlacionada</span>
									</span>
								)}
							</div>

							{qualityMeta && (
								<div
									role="note"
									aria-label={`Advertencia de calidad de dato: ${qualityMeta.label}`}
									data-testid="station-quality-warning"
									className="flex gap-2.5 rounded-xl border border-amber-600/40 bg-amber-500/15 p-3 text-xs text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-50"
								>
									<IconWarning
										className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300"
										aria-hidden="true"
									/>
									<div className="min-w-0 space-y-1">
										<p className="font-semibold">{qualityMeta.label}</p>
										<p>
											{qualityMeta.description} Fuente:{" "}
											{AGENCY_LABELS[station.agency]}.
										</p>
									</div>
								</div>
							)}

							<DirectionsButton
								destination={{
									lat: station.coordinates[1],
									lng: station.coordinates[0],
								}}
								destinationLabel={station.name}
							/>

							{hasProxyNote && (
								<div
									role="note"
									aria-label="Nota de estación correlacionada"
									className="flex gap-2.5 rounded-xl bg-surface-tint p-3 text-xs text-surface-tint-foreground"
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
										{station.proxyNote &&
											station.proxyNote.trim().length > 0 && (
												<p
													lang="en"
													className="wrap-break-word text-muted-foreground"
												>
													{station.proxyNote}
												</p>
											)}
									</div>
								</div>
								)}

							<section className="space-y-3">
								<h3 className="text-sm font-semibold text-foreground">
									Lectura actual
								</h3>

								{reading ? (
									<>
										<p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums sm:text-4xl">
											{formatMeters(reading.levelMeters)}
										</p>
										<dl className="grid grid-cols-1 gap-3 rounded-xl bg-surface-tint p-3 text-sm text-surface-tint-foreground tabular-nums min-[360px]:grid-cols-2">
											{!compact && (
												<>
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
															<span className="block text-xs text-muted-foreground">
																{station.scaleSystem}
															</span>
														</dd>
													</div>
												</>
											)}
											<div>
												<dt className="text-xs text-muted-foreground">
													{deltaPeriodHours === 24
														? "Variación diaria"
														: `Variación cada ${deltaPeriodHours} h`}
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
														<span className="block text-xs font-normal text-muted-foreground">
															{formatRelativeTime(reading.observedAt)}
														</span>
													</time>
												</dd>
											</div>
											{!compact && (
												<div>
													<dt className="text-xs text-muted-foreground">
														Sincronizado
													</dt>
													<dd className="font-medium text-foreground">
														<time dateTime={reading.fetchedAt}>
															{formatInstant(reading.fetchedAt)}
															<span className="block text-xs font-normal text-muted-foreground">
																{formatRelativeTime(reading.fetchedAt)}
															</span>
														</time>
													</dd>
												</div>
											)}
										</dl>
									</>
								) : (
									<div
										role="status"
										className="space-y-2 rounded-xl bg-surface-tint p-3 text-xs text-muted-foreground"
									>
										<p>
											Sin lectura disponible aún (estado:{" "}
											{syncMeta?.label ?? station.syncStatus}).
										</p>
										<p>
											Sistema de escala:{" "}
											<span className="font-medium text-foreground">
												{SCALE_SYSTEM_LABELS[station.scaleSystem]}
												{!compact && <> ({station.scaleSystem})</>}
											</span>
										</p>
									</div>
								)}
							</section>

							{compact && (
								<details className="group rounded-xl bg-surface-tint">
									<summary className="flex min-h-11 cursor-pointer touch-manipulation items-center justify-between gap-2 px-3 text-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2">
										Detalle técnico
										<IconExpandMore
											className="size-5 shrink-0 transition-transform group-open:rotate-180"
											aria-hidden="true"
										/>
									</summary>
									<div className="space-y-3 px-3 pb-3">
										<dl className="grid grid-cols-1 gap-3 text-sm tabular-nums min-[360px]:grid-cols-2">
											{technicalItems.map((item) => (
												<div key={item.label}>
													<dt className="text-xs text-muted-foreground">
														{item.label}
													</dt>
													<dd className="font-medium text-foreground">
														{item.value}
													</dd>
												</div>
											))}
										</dl>
										<div className="space-y-2">
											<h3 className="text-sm font-semibold text-foreground">
												Niveles de referencia oficiales
											</h3>
											<dl className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
												{officialLevels.map((level) => (
													<div
														key={level.label}
														className="rounded-xl bg-background/70 p-2.5"
													>
														<dt className="text-muted-foreground">
															{level.label}
														</dt>
														<dd className="mt-1 font-semibold text-foreground">
															{formatMeters(level.value, "—")}
														</dd>
													</div>
												))}
											</dl>
										</div>
									</div>
								</details>
							)}

							{!compact && (
								<section className="space-y-2">
									<h3 className="text-sm font-semibold text-foreground">
										Niveles de referencia oficiales
									</h3>
									<dl className="grid grid-cols-1 gap-2 text-center text-xs tabular-nums min-[360px]:grid-cols-3">
										{officialLevels.map((level) => (
											<div
												key={level.label}
												className="rounded-xl bg-surface-tint p-2.5 text-surface-tint-foreground"
											>
												<dt className="text-muted-foreground">
													{level.label}
												</dt>
												<dd className="mt-1 font-semibold text-foreground">
													{formatMeters(level.value, "—")}
												</dd>
											</div>
										))}
									</dl>
								</section>
							)}

							{referenceMarks.length > 0 && (
								<section className="space-y-2">
									<h3 className="text-sm font-semibold text-foreground">
										Marcas de referencia
									</h3>
									<ul className="space-y-0.5 rounded-xl bg-surface-tint p-1 text-sm text-surface-tint-foreground tabular-nums">
										{referenceMarks.map((mark) => {
											const comparison = compareToReferenceLevel(
												reading?.levelMeters,
												mark,
											);
											return (
												<li
													key={mark.id}
													className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2"
												>
													<span className="font-medium text-foreground">
														{mark.label}{" "}
														<span className="font-normal text-muted-foreground">
															{formatMeters(mark.levelMeters)}
														</span>
													</span>
													<span className="shrink-0 font-semibold text-foreground">
														{formatSignedMeters(
															comparison.deltaMeters,
															"S/D",
														)}
													</span>
												</li>
											);
										})}
									</ul>
								</section>
							)}

						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
