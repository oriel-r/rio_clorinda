import IconLink from "~icons/material-symbols/link-rounded";
import { FloodStatusIcon } from "@/features/hydrometry/components/FloodStatusIcon";
import { formatMeters } from "@/features/hydrometry/hydrometry.format";
import type { InBoundsStationPoint } from "@/features/hydrometry/hydrometry.geometry";
import {
	FLOOD_STATUS_META,
	RIVER_LABELS,
} from "@/features/hydrometry/hydrometry.labels";
import { cn } from "@/lib/utils";
import type { HydrometryStationSnapshot } from "../../../../shared/api";

export interface StationMarkersOverlayProps {
	stations: readonly InBoundsStationPoint<HydrometryStationSnapshot>[];
	selectedStationId: string | null;
	onSelectStation: (stationId: string) => void;
}

export function StationMarkersOverlay({
	stations,
	selectedStationId,
	onSelectStation,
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
				const levelText = formatMeters(station.reading?.levelMeters, "S/D");
				const isSelected = selectedStationId === station.id;
				const proxyLabel = station.isProxied
					? ", referencia correlacionada con Asunción"
					: "";
				const ariaLabel = `${station.name}, ${RIVER_LABELS[station.river]}, nivel ${levelText}, estado ${statusMeta.label}${proxyLabel}`;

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
							transform: "translate(-50%, -50%)",
						}}
						className={cn(
							"pointer-events-auto absolute inline-flex min-h-7 min-w-11 items-center gap-1.5 rounded-xl border px-2 py-1 text-left text-xs shadow-md backdrop-blur-md transition-colors hover:z-20 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
							statusMeta.markerClass,
							station.isProxied && "border-dashed",
							isSelected && "z-20 ring-2 ring-ring ring-offset-1",
						)}
					>
						<FloodStatusIcon
							status={floodStatus}
							className="size-3.5 shrink-0"
						/>
						<span className="flex min-w-0 flex-col leading-tight">
							<span className="max-w-40 font-medium text-foreground">
								{station.name}
							</span>
							<span className="flex flex-wrap items-center gap-1 text-[0.6875rem] text-muted-foreground">
								<span>{RIVER_LABELS[station.river]}</span>
								<span aria-hidden="true">·</span>
								<span className="font-semibold text-foreground tabular-nums">
									{levelText}
								</span>
								<span className="sr-only">({statusMeta.label})</span>
								{station.isProxied && (
									<span className="inline-flex items-center gap-0.5 rounded-full border border-border bg-muted px-1.5 py-0.5 text-[0.625rem] font-medium text-foreground">
										<IconLink className="size-3 shrink-0" aria-hidden="true" />
										<span>Correlación Asunción</span>
									</span>
								)}
							</span>
						</span>
					</button>
				);
			})}
		</div>
	);
}
