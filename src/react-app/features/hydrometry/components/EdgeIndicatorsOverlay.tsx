import IconArrowUpward from "~icons/material-symbols/arrow-upward-rounded";
import IconLink from "~icons/material-symbols/link-rounded";
import { FloodStatusIcon } from "@/features/hydrometry/components/FloodStatusIcon";
import { formatMeters } from "@/features/hydrometry/hydrometry.format";
import type {
	OutOfBoundsStationIndicator,
	ViewportEdge,
} from "@/features/hydrometry/hydrometry.geometry";
import {
	FLOOD_STATUS_META,
	RIVER_LABELS,
	SYNC_STATUS_META,
} from "@/features/hydrometry/hydrometry.labels";
import { cn } from "@/lib/utils";
import type { HydrometryStationSnapshot } from "../../../../shared/api";

const EDGE_TRANSFORM: Record<ViewportEdge, string> = {
	top: "translate(-50%, 0%)",
	bottom: "translate(-50%, -100%)",
	left: "translate(0%, -50%)",
	right: "translate(-100%, -50%)",
};

const EDGE_LABELS: Record<ViewportEdge, string> = {
	top: "norte",
	right: "este",
	bottom: "sur",
	left: "oeste",
};

export interface EdgeIndicatorsOverlayProps {
	indicators: readonly OutOfBoundsStationIndicator<HydrometryStationSnapshot>[];
	selectedStationId: string | null;
	onSelectStation: (stationId: string) => void;
	animatePositions?: boolean;
}

export function EdgeIndicatorsOverlay({
	indicators,
	selectedStationId,
	onSelectStation,
	animatePositions = false,
}: EdgeIndicatorsOverlayProps) {
	if (indicators.length === 0) {
		return null;
	}

	return (
		<div
			role="group"
			aria-label="Indicadores de estaciones fuera del mapa"
			className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
		>
			{indicators.map((indicator) => {
				const { station, x, y, edge, bearingDeg } = indicator;
				const floodStatus = station.reading?.floodStatus ?? "unknown";
				const statusMeta = FLOOD_STATUS_META[floodStatus];
				const isDegradedSync =
					station.syncStatus === "stale" || station.syncStatus === "error";
				const syncMeta = isDegradedSync
					? SYNC_STATUS_META[station.syncStatus]
					: null;
				const levelText =
					station.reading !== null
						? formatMeters(station.reading.levelMeters)
						: SYNC_STATUS_META[station.syncStatus].label;
				const isSelected = selectedStationId === station.id;
				const roundedBearing = Math.round(bearingDeg);
				const syncLabel =
					station.reading !== null && syncMeta ? `, ${syncMeta.label}` : "";
				const proxyLabel = station.isProxied
					? ", referencia correlacionada con Asunción"
					: "";
				const ariaLabel = `${station.name}, ${RIVER_LABELS[station.river]}, ${levelText}, fuera del mapa hacia el ${EDGE_LABELS[edge]}${syncLabel}${proxyLabel}`;

				return (
					<button
						key={station.id}
						type="button"
						data-testid={`edge-indicator-${station.id}`}
						data-station-id={station.id}
						data-edge={edge}
						data-bearing-deg={roundedBearing}
						data-proxied={station.isProxied ? "true" : undefined}
						aria-pressed={isSelected}
						aria-label={ariaLabel}
						onClick={() => onSelectStation(station.id)}
						style={{
							left: `${x}px`,
							top: `${y}px`,
							transform: EDGE_TRANSFORM[edge],
						}}
						className={cn(
							"pointer-events-auto absolute inline-flex min-h-11 max-w-36 touch-manipulation items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs shadow-md backdrop-blur-md transition-colors hover:z-20 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-[0.98]",
							animatePositions &&
								"motion-safe:transition-[left,top,transform,background-color,border-color,color] motion-safe:duration-[340ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]",
							statusMeta.markerClass,
							station.isProxied && "border-dashed",
							isSelected && "z-20 ring-2 ring-ring ring-offset-1",
						)}
					>
						<IconArrowUpward
							className="size-4 shrink-0 text-foreground"
							style={{ transform: `rotate(${roundedBearing}deg)` }}
							aria-hidden="true"
						/>
						<span className="flex min-w-0 flex-col leading-tight">
							<span className="flex min-w-0 items-center gap-1 font-medium text-foreground">
								<FloodStatusIcon
									status={floodStatus}
									className="size-3 shrink-0"
								/>
								<span className="truncate">{station.name}</span>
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
								{syncMeta && (
									<span
										aria-hidden="true"
										className={cn(
											"size-1.5 shrink-0 rounded-full sm:hidden",
											station.syncStatus === "error"
												? "bg-destructive"
												: "bg-amber-500",
										)}
									/>
								)}
								{station.isProxied && (
									<IconLink
										className="size-3 shrink-0 text-foreground sm:hidden"
										aria-hidden="true"
									/>
								)}
							</span>
							{station.reading !== null && syncMeta && (
								<span
									className={cn(
										"mt-0.5 hidden w-fit items-center rounded-full border px-1.5 py-0.5 text-xs leading-none font-medium sm:inline-flex",
										syncMeta.badgeClass,
									)}
								>
									{syncMeta.label}
								</span>
							)}
							{station.isProxied && (
								<span className="mt-0.5 hidden w-fit items-center gap-0.5 rounded-full border border-border bg-muted px-1.5 py-0.5 text-xs leading-none font-medium text-foreground sm:inline-flex">
									<IconLink className="size-3 shrink-0" aria-hidden="true" />
									<span>Correlación Asunción</span>
								</span>
							)}
						</span>
					</button>
				);
			})}
		</div>
	);
}
