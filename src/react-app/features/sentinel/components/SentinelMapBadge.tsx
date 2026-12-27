import IconSatelliteAlt from "~icons/material-symbols/satellite-alt-rounded";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	formatCloudCover,
	formatSentinelDateTime,
	formatSentinelShortDate,
} from "@/features/sentinel/sentinel.format";
import { SENTINEL_SENSOR_META } from "@/features/sentinel/sentinel.layers";
import { useIsCompactViewport } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import {
	SENTINEL_MAX_OPACITY,
	SENTINEL_MIN_OPACITY,
	type SentinelScan,
	type SentinelSensor,
} from "../../../../shared/sentinel";

export interface ActiveSentinelLayerInfo {
	sensor: SentinelSensor;
	scan: SentinelScan;
	scans: readonly SentinelScan[];
}

export interface SentinelMapBadgeProps {
	activeLayers: readonly ActiveSentinelLayerInfo[];
	demoMode: boolean;
	opacity: number;
	onOpacityChange: (opacity: number) => void;
	onSelectScan: (sensor: SentinelSensor, scanId: string) => void;
}

function buildCompactBadgeLabel(
	activeLayers: readonly ActiveSentinelLayerInfo[],
): string {
	if (activeLayers.length === 1) {
		const item = activeLayers[0];
		const meta = SENTINEL_SENSOR_META[item.sensor];
		return `${meta.shortLabel} · ${formatSentinelShortDate(item.scan.capturedAt)}`;
	}
	return activeLayers
		.map((item) => SENTINEL_SENSOR_META[item.sensor].shortLabel)
		.join(" + ");
}

export function SentinelMapBadge({
	activeLayers,
	demoMode,
	opacity,
	onOpacityChange,
	onSelectScan,
}: SentinelMapBadgeProps) {
	const isCompact = useIsCompactViewport();

	if (activeLayers.length === 0) {
		return null;
	}

	const label = buildCompactBadgeLabel(activeLayers);
	const opacityPct = Math.round(opacity * 100);

	return (
		<div
			className={cn(
				"fixed z-20",
				isCompact
					? "top-[calc(max(0.75rem,env(safe-area-inset-top,0px))+3.25rem)] left-[max(0.75rem,env(safe-area-inset-left,0px))]"
					: "bottom-[max(1rem,env(safe-area-inset-bottom,0px))] left-[calc(var(--desktop-sidebar-offset,0px)+(100vw-var(--desktop-sidebar-offset,0px))/2)] -translate-x-1/2",
			)}
		>
			<Popover>
				<PopoverTrigger
					render={
						<Button
							type="button"
							variant="ghost"
							className="h-10 min-h-10 gap-2 rounded-2xl border border-border bg-background/85 px-3 text-xs font-medium text-foreground shadow-md backdrop-blur-md hover:bg-muted/90 active:scale-95"
							aria-label={`Capa satelital activa: ${label}. Ver leyenda y fechas`}
						>
							<span className="flex items-center -space-x-1" aria-hidden="true">
								{activeLayers.map((item) => (
									<span
										key={item.sensor}
										className="size-2.5 rounded-full ring-2 ring-background"
										style={{
											backgroundColor:
												SENTINEL_SENSOR_META[item.sensor].waterColorHex,
										}}
									/>
								))}
							</span>
							<IconSatelliteAlt
								className="size-4 shrink-0 text-muted-foreground"
								aria-hidden="true"
							/>
							<span className="whitespace-nowrap">{label}</span>
							{demoMode && (
								<span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
									Demo
								</span>
							)}
						</Button>
					}
				/>
				<PopoverContent
					side={isCompact ? "bottom" : "top"}
					align={isCompact ? "start" : "center"}
					sideOffset={8}
					className="w-[min(20rem,calc(100vw-1.5rem))]"
				>
					<div className="flex flex-col gap-3 p-3.5">
						<div className="flex items-center justify-between gap-2">
							<PopoverTitle className="text-sm font-semibold text-foreground">
								Agua satelital (Sentinel)
							</PopoverTitle>
							{demoMode && (
								<span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground uppercase">
									Demo
								</span>
							)}
						</div>

						{activeLayers.map((item) => {
							const meta = SENTINEL_SENSOR_META[item.sensor];
							const cloudLabel = formatCloudCover(item.scan.cloudCoverPct);
							return (
								<div
									key={item.sensor}
									className="flex flex-col gap-2 rounded-xl bg-muted/50 p-2.5"
								>
									<div className="flex flex-col gap-0.5">
										<p className="text-xs font-semibold text-foreground">
											{meta.label}
										</p>
										<p className="text-xs text-muted-foreground">
											{formatSentinelDateTime(item.scan.capturedAt)}
											{cloudLabel ? ` · ${cloudLabel}` : ""}
										</p>
									</div>

									<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
										<span className="inline-flex items-center gap-1.5">
											<span
												className="size-2.5 rounded-sm"
												style={{ backgroundColor: meta.waterColorHex }}
												aria-hidden="true"
											/>
											{meta.waterLabel}
										</span>
										<span className="inline-flex items-center gap-1.5">
											<span
												className="size-2.5 rounded-sm"
												style={{ backgroundColor: meta.saturatedColorHex }}
												aria-hidden="true"
											/>
											{meta.saturatedLabel}
										</span>
									</div>

									{item.scans.length > 1 && (
										<label className="flex flex-col gap-1">
											<span className="text-[11px] font-medium text-muted-foreground">
												Pasada
											</span>
											<select
												aria-label={`Fecha de ${meta.label}`}
												value={item.scan.id}
												onChange={(event) =>
													onSelectScan(item.sensor, event.target.value)
												}
												className="h-9 rounded-lg border border-border bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
											>
												{item.scans.map((scan) => {
													const cc = formatCloudCover(scan.cloudCoverPct);
													return (
														<option key={scan.id} value={scan.id}>
															{formatSentinelShortDate(scan.capturedAt)}
															{cc ? ` · ${cc}` : ""}
														</option>
													);
												})}
											</select>
										</label>
									)}
								</div>
							);
						})}

						<label className="flex flex-col gap-1.5">
							<span className="flex items-center justify-between text-xs text-muted-foreground">
								<span>Opacidad satelital</span>
								<span className="font-medium text-foreground">
									{opacityPct}%
								</span>
							</span>
							<input
								type="range"
								min={Math.round(SENTINEL_MIN_OPACITY * 100)}
								max={Math.round(SENTINEL_MAX_OPACITY * 100)}
								step={5}
								value={opacityPct}
								onChange={(event) =>
									onOpacityChange(Number(event.target.value) / 100)
								}
								className="h-2 w-full cursor-pointer accent-primary"
							/>
						</label>

						<p className="text-[11px] leading-snug text-muted-foreground">
							Referencia orientativa a ~14 m/píxel (Copernicus ESA). Puede no
							reflejar anegamientos posteriores a la fecha de captura.
						</p>
					</div>
				</PopoverContent>
			</Popover>
		</div>
	);
}
