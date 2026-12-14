import { useEffect, useId, useRef, useState } from "react";
import IconExpandLess from "~icons/material-symbols/expand-less-rounded";
import IconExpandMore from "~icons/material-symbols/expand-more-rounded";
import IconTrendingDown from "~icons/material-symbols/trending-down-rounded";
import IconTrendingFlat from "~icons/material-symbols/trending-flat-rounded";
import IconTrendingUp from "~icons/material-symbols/trending-up-rounded";
import IconWarning from "~icons/material-symbols/warning-rounded";
import { TrendSparkline } from "@/features/hydrometry/components/TrendSparkline";
import {
	formatInstant,
	formatMeters,
	formatSignedMeters,
} from "@/features/hydrometry/hydrometry.format";
import type { HudExclusionRect } from "@/features/hydrometry/hydrometry.geometry";
import {
	RIVER_LABELS,
	TREND_DIRECTION_LABELS,
} from "@/features/hydrometry/hydrometry.labels";
import type {
	HydrometryUpstreamTrend,
	RiverId,
	TrendDirection,
} from "../../../../shared/api";

export interface UpstreamTrendPanelProps {
	upstreamTrends: readonly HydrometryUpstreamTrend[];
	isLoading: boolean;
	isError: boolean;
	errorMessage: string | null;
	lastSuccessfulSyncAt: string | null;
	onSelectStation: (stationId: string) => void;
	onBoundsChange?: (rect: HudExclusionRect | null) => void;
	onExpandedChange?: (expanded: boolean) => void;
}

function TrendDirectionIcon({
	direction,
}: {
	direction: TrendDirection | null;
}) {
	switch (direction) {
		case "rising":
			return <IconTrendingUp className="size-3.5 shrink-0" aria-hidden="true" />;
		case "falling":
			return (
				<IconTrendingDown className="size-3.5 shrink-0" aria-hidden="true" />
			);
		case "steady":
		default:
			return (
				<IconTrendingFlat className="size-3.5 shrink-0" aria-hidden="true" />
			);
	}
}

export function UpstreamTrendPanel({
	upstreamTrends,
	isLoading,
	isError,
	errorMessage,
	lastSuccessfulSyncAt,
	onSelectStation,
	onBoundsChange,
	onExpandedChange,
}: UpstreamTrendPanelProps) {
	const [expanded, setExpanded] = useState(true);
	const listId = useId();
	const asideRef = useRef<HTMLElement | null>(null);

	const perRiverTrends: HydrometryUpstreamTrend[] = [];
	const seenRivers = new Set<RiverId>();
	for (const trend of upstreamTrends) {
		if (!seenRivers.has(trend.river)) {
			seenRivers.add(trend.river);
			perRiverTrends.push(trend);
		}
	}

	const trendCount = perRiverTrends.length;
	useEffect(() => {
		if (!onBoundsChange) {
			return;
		}
		const el = asideRef.current;
		if (!el) {
			return;
		}

		const reportBounds = () => {
			const rect = el.getBoundingClientRect();
			const looksLikeMeasuredPanel =
				Number.isFinite(rect.width) &&
				Number.isFinite(rect.height) &&
				rect.width > 0 &&
				rect.height > 0 &&
				rect.width <= 380 &&
				!(rect.left === 0 && rect.top === 0 && rect.height >= 450);

			if (looksLikeMeasuredPanel) {
				onBoundsChange({
					left: Math.max(0, Math.floor(rect.left)),
					top: Math.max(0, Math.floor(rect.top)),
					right: Math.ceil(rect.right),
					bottom: Math.ceil(rect.bottom),
				});
			} else {
				onBoundsChange(null);
			}
		};

		reportBounds();

		let observer: ResizeObserver | null = null;
		if (typeof ResizeObserver !== "undefined") {
			observer = new ResizeObserver(() => {
				reportBounds();
			});
			observer.observe(el);
		}
		window.addEventListener("resize", reportBounds);

		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", reportBounds);
		};
	}, [expanded, isError, isLoading, onBoundsChange, trendCount]);

	return (
		<aside
			ref={asideRef}
			aria-label="Tendencia aguas arriba (7 días)"
			className="pointer-events-auto fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] left-[max(0.75rem,env(safe-area-inset-left,0px))] z-20 flex max-h-[calc(100dvh-8rem)] w-[min(21rem,calc(100vw-5.25rem))] flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-background/90 p-3 text-foreground shadow-md backdrop-blur-md sm:w-80"
		>
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0 flex-1">
					<h2 className="text-sm font-semibold text-balance text-foreground">
						Tendencia aguas arriba (7 días)
					</h2>
					<p className="text-[0.6875rem] text-muted-foreground">
						{lastSuccessfulSyncAt
							? `Actualizado: ${formatInstant(lastSuccessfulSyncAt)}`
							: isLoading
								? "Consultando estaciones oficiales…"
								: "Sin sincronización confirmada"}
					</p>
				</div>
				<button
					type="button"
					aria-expanded={expanded}
					aria-controls={listId}
					aria-label={
						expanded
							? "Contraer panel de tendencia aguas arriba"
							: "Expandir panel de tendencia aguas arriba"
					}
					onClick={() => {
						const next = !expanded;
						setExpanded(next);
						onExpandedChange?.(next);
					}}
					className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-transparent text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
				>
					{expanded ? (
						<IconExpandLess className="size-5" aria-hidden="true" />
					) : (
						<IconExpandMore className="size-5" aria-hidden="true" />
					)}
				</button>
			</div>

			{expanded && (
				<div id={listId} className="space-y-2">
					{isLoading && perRiverTrends.length === 0 ? (
						<p role="status" className="text-xs text-muted-foreground">
							Cargando tendencias aguas arriba…
						</p>
					) : isError && perRiverTrends.length === 0 ? (
						<p
							role="alert"
							className="rounded-xl border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive dark:text-red-200"
						>
							{errorMessage ??
								"No se pudo obtener el estado hidrométrico actual."}
						</p>
					) : perRiverTrends.length === 0 ? (
						<p role="status" className="text-xs text-muted-foreground">
							Sin datos de tendencia disponibles.
						</p>
					) : (
						<ul className="space-y-2">
							{perRiverTrends.map((trend) => {
								const directionLabel = trend.trendDirection
									? TREND_DIRECTION_LABELS[trend.trendDirection]
									: "Sin tendencia";
								const latestText = formatMeters(trend.latestLevelMeters, "S/D");
								const deltaText = formatSignedMeters(trend.deltaMeters, "—");

								return (
									<li key={trend.stationId}>
										<button
											type="button"
											data-testid={`upstream-trend-card-${trend.river}`}
											onClick={() => onSelectStation(trend.stationId)}
											className="flex w-full flex-col gap-1.5 rounded-xl border border-border bg-card/80 p-2.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
										>
											<div className="flex items-start justify-between gap-2">
												<div className="min-w-0 flex-1">
													<p className="text-[0.6875rem] font-medium text-muted-foreground">
														{RIVER_LABELS[trend.river]}
													</p>
													<p className="text-xs font-semibold text-foreground">
														{trend.stationName}
													</p>
												</div>
												<div className="shrink-0 text-right tabular-nums">
													<p className="text-sm font-semibold text-foreground">
														{latestText}
													</p>
													<p className="text-[0.6875rem] text-muted-foreground">
														Δ 7d: {deltaText}
													</p>
												</div>
											</div>

											<div className="flex flex-wrap items-center gap-1.5">
												<span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium text-foreground">
													<TrendDirectionIcon direction={trend.trendDirection} />
													<span>{directionLabel}</span>
												</span>

												{trend.floodRiseApproaching && (
													<span
														role="status"
														className="inline-flex items-center gap-1 rounded-full border border-amber-600/60 bg-amber-500/20 px-2 py-0.5 text-[0.6875rem] font-semibold text-amber-950 dark:border-amber-400/60 dark:bg-amber-500/25 dark:text-amber-100"
													>
														<IconWarning
															className="size-3.5 shrink-0"
															aria-hidden="true"
														/>
														<span>Crecida aproximándose</span>
													</span>
												)}
											</div>

											<TrendSparkline
												points={trend.points}
												stationName={trend.stationName}
												alertLevelMeters={trend.alertLevelMeters}
											/>
										</button>
									</li>
								);
							})}
						</ul>
					)}
				</div>
			)}
		</aside>
	);
}
