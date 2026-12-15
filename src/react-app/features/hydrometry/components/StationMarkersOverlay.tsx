import IconLink from "~icons/material-symbols/link-rounded";
import { FloodStatusIcon } from "@/features/hydrometry/components/FloodStatusIcon";
import { formatMeters } from "@/features/hydrometry/hydrometry.format";
import type { InBoundsStationPoint } from "@/features/hydrometry/hydrometry.geometry";
import {
	FLOOD_STATUS_META,
	RIVER_LABELS,
	SYNC_STATUS_META,
} from "@/features/hydrometry/hydrometry.labels";
import { cn } from "@/lib/utils";
import type { HydrometryStationSnapshot } from "../../../../shared/api";

export interface StationMarkersOverlayProps {
	stations: readonly InBoundsStationPoint<HydrometryStationSnapshot>[];
	selectedStationId: string | null;
	onSelectStation: (stationId: string) => void;
	viewportSize?: { width: number; height: number };
	compact?: boolean;
	fontScale?: number;
}

export function StationMarkersOverlay({
	stations,
	selectedStationId,
	onSelectStation,
	viewportSize,
	compact = false,
	fontScale = 1,
}: StationMarkersOverlayProps) {
	return (
		<div
			role="group"
			aria-label="Estaciones hidrométricas visibles en el mapa"
			className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
		>
			{stations.map(({ station, x, y }) => {
				const floodStatus = station.reading?.floodStatus ?? "unknown";
				const statusMeta = FLOOD_STATUS_META[floodStatus];
				const isDegradedSync =
					station.syncStatus === "stale" || station.syncStatus === "error";
				const syncMeta = isDegradedSync
					? SYNC_STATUS_META[station.syncStatus]
					: null;
				const levelText = formatMeters(station.reading?.levelMeters, "S/D");
				const isSelected = selectedStationId === station.id;
				const syncLabel = syncMeta ? `, ${syncMeta.label}` : "";
				const proxyLabel = station.isProxied
					? ", referencia correlacionada con Asunción"
					: "";
				const ariaLabel = `${station.name}, ${RIVER_LABELS[station.river]}, nivel ${levelText}, estado ${statusMeta.label}${syncLabel}${proxyLabel}`;
				const width = viewportSize?.width ?? 0;
				const height = viewportSize?.height ?? 0;
				const edgeMarginX = (compact ? 48 : 112) * fontScale;
				const edgeMarginY = (compact ? 24 : 56) * fontScale;
				const anchorX =
					width > 0 && x < edgeMarginX
						? "0%"
						: width > 0 && x > width - edgeMarginX
							? "-100%"
							: "-50%";
				const anchorY =
					height > 0 && y < edgeMarginY
						? "0%"
						: height > 0 && y > height - edgeMarginY
							? "-100%"
							: "-50%";

				return (
					<button
						key={station.id}
						type="button"
						data-testid={`station-marker-${station.id}`}
						data-station-id={station.id}
						data-proxied={station.isProxied ? "true" : undefined}
						aria-pressed={isSelected}
						aria-label={ariaLabel}
						onClick={() => onSelectStation(station.id)}
						style={{
							left: `${x}px`,
							top: `${y}px`,
							transform: `translate(${anchorX}, ${anchorY})`,
						}}
						className={cn(
							"pointer-events-auto absolute inline-flex min-h-11 min-w-11 touch-manipulation items-center gap-1.5 rounded-xl border px-2 py-1.5 text-left text-xs shadow-md backdrop-blur-md transition-colors hover:z-20 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-[0.98]",
							compact && "w-max gap-2 rounded-full px-3 text-sm",
							statusMeta.markerClass,
							station.isProxied && "border-dashed",
							isSelected && "z-20 ring-2 ring-ring ring-offset-1",
						)}
					>
						{compact ? (
							<>
								<FloodStatusIcon
									status={floodStatus}
									className="size-4 shrink-0"
								/>
								<span className="font-semibold whitespace-nowrap text-foreground tabular-nums">
									{levelText}
								</span>
								{syncMeta && (
									<span
										aria-hidden="true"
										className={cn(
											"absolute -top-1 -right-1 size-2.5 rounded-full ring-2 ring-background",
											station.syncStatus === "error"
												? "bg-destructive"
												: "bg-amber-500",
										)}
									/>
								)}
							</>
						) : (
							<>
								<FloodStatusIcon
									status={floodStatus}
									className="size-3.5 shrink-0"
								/>
								<span className="flex min-w-0 flex-col leading-tight">
									<span className="max-w-[9.5rem] truncate font-medium text-foreground sm:max-w-40">
										{station.name}
									</span>
									<span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
										<span className="hidden sm:inline">
											{RIVER_LABELS[station.river]}
										</span>
										<span className="hidden sm:inline" aria-hidden="true">
											·
										</span>
										<span className="font-semibold text-foreground tabular-nums">
											{levelText}
										</span>
										<span className="sr-only">({statusMeta.label})</span>
										{syncMeta && (
											<span
												className={cn(
													"hidden items-center rounded-full border px-1.5 py-0.5 text-xs font-medium sm:inline-flex",
													syncMeta.badgeClass,
												)}
											>
												{syncMeta.label}
											</span>
										)}
										{station.isProxied && (
											<span className="hidden items-center gap-0.5 rounded-full border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground sm:inline-flex">
												<IconLink
													className="size-3 shrink-0"
													aria-hidden="true"
												/>
												<span>Correlación Asunción</span>
											</span>
										)}
									</span>
								</span>
							</>
						)}
					</button>
				);
			})}
		</div>
	);
}
