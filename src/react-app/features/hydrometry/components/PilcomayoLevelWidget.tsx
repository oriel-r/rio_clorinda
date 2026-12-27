import IconChevronRight from "~icons/material-symbols/chevron-right-rounded";
import {
	formatMeters,
	formatObservationShort,
} from "@/features/hydrometry/hydrometry.format";
import { RIVER_LABELS } from "@/features/hydrometry/hydrometry.labels";
import type { RiverLevelRow } from "@/features/hydrometry/river-levels";
import { cn } from "@/lib/utils";

export interface PilcomayoLevelWidgetProps {
	row: RiverLevelRow | null;
	isLoading: boolean;
	compact: boolean;
	onSelectStation: (stationId: string) => void;
}

export function PilcomayoLevelWidget({
	row,
	isLoading,
	compact,
	onSelectStation,
}: PilcomayoLevelWidgetProps) {
	const reading = row?.station.reading ?? null;
	const hasOutOfWindowReading =
		row?.trend != null &&
		row.trend.points.length === 0 &&
		row.trend.latestLevelMeters === null &&
		reading !== null;
	const levelText = hasOutOfWindowReading
		? formatMeters(reading?.levelMeters, "S/D")
		: formatMeters(row?.trend?.latestLevelMeters ?? reading?.levelMeters, "S/D");
	const observedText = row?.observedAt
		? formatObservationShort(
				row.observedAt,
				row.observationTimePrecision ?? "instant",
			)
		: "Sin medición";
	const label = row?.displayName ?? "Puerto Pilcomayo";
	const riverLabel = row ? RIVER_LABELS[row.river] : "Río Paraguay";

	return (
		<div
			data-testid="pilcomayo-level-widget"
			className={cn(
				"pointer-events-auto fixed z-20 motion-safe:animate-[widget-fade-in_260ms_var(--ease-drawer)_both]",
				compact
					? "bottom-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px)+0.75rem)] left-[max(0.75rem,env(safe-area-inset-left,0px))]"
					: "bottom-[max(1rem,env(safe-area-inset-bottom,0px))] left-[calc(var(--desktop-sidebar-offset,4.5rem)+0.75rem)]",
			)}
		>
			<button
				type="button"
				disabled={!row}
				aria-label={
					row
						? `${riverLabel}, ${label}, nivel ${levelText}, ${observedText}`
						: "Nivel del río, sin datos"
				}
				onClick={() => {
					if (row) {
						onSelectStation(row.station.id);
					}
				}}
				className={cn(
					"flex min-w-[10.5rem] touch-manipulation items-center gap-2 rounded-2xl border border-border bg-background/90 px-3 py-2 text-left shadow-md backdrop-blur-md transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
					row
						? "hover:bg-muted/70 active:bg-muted/80"
						: "cursor-default opacity-90",
				)}
			>
				<span className="min-w-0 flex-1">
					<span className="block text-[11px] font-medium leading-tight text-muted-foreground">
						{riverLabel}
					</span>
					<span className="mt-0.5 block truncate text-xs leading-tight font-semibold text-foreground">
						{isLoading && !row ? "Cargando…" : label}
					</span>
					<span className="mt-0.5 flex items-baseline gap-1.5">
						<span className="text-base font-bold leading-none text-foreground tabular-nums">
							{isLoading && !row ? "—" : levelText}
						</span>
						<span className="truncate text-[11px] leading-tight text-muted-foreground tabular-nums">
							{isLoading && !row ? "" : observedText}
						</span>
					</span>
				</span>
				{row && (
					<IconChevronRight
						className="size-4 shrink-0 text-muted-foreground"
						aria-hidden="true"
					/>
				)}
			</button>
		</div>
	);
}
