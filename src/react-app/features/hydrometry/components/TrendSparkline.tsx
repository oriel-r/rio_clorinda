import { formatMeters } from "@/features/hydrometry/hydrometry.format";
import type { HydrometryTrendPoint } from "../../../../shared/api";

export interface TrendSparklineProps {
	points: readonly HydrometryTrendPoint[];
	stationName: string;
	alertLevelMeters?: number | null;
	compact?: boolean;
}

const SVG_WIDTH = 120;
const SVG_HEIGHT = 32;
const PAD_X = 4;
const PAD_Y = 4;

export function TrendSparkline({
	points,
	stationName,
	alertLevelMeters = null,
	compact = false,
}: TrendSparklineProps) {
	const finitePoints = points.filter(
		(point) =>
			typeof point.levelMeters === "number" &&
			Number.isFinite(point.levelMeters),
	);

	if (finitePoints.length === 0) {
		return (
			<p
				className={
					compact ? "sr-only" : "text-xs text-muted-foreground"
				}
			>
				Sin datos esta semana
			</p>
		);
	}

	if (finitePoints.length === 1) {
		const single = finitePoints[0];
		const label = `Últimos 7 días en ${stationName}: solo hay una medición de ${formatMeters(single.levelMeters)}`;
		return (
			<div className="space-y-1">
				<svg
					role="img"
					aria-label={label}
					viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
					preserveAspectRatio="none"
					className="h-8 w-full overflow-visible text-primary"
				>
					<line
						x1={PAD_X}
						y1={SVG_HEIGHT / 2}
						x2={SVG_WIDTH - PAD_X}
						y2={SVG_HEIGHT / 2}
						stroke="currentColor"
						strokeOpacity={0.25}
						strokeWidth={1}
						strokeDasharray="2 2"
					/>
					<circle
						cx={SVG_WIDTH / 2}
						cy={SVG_HEIGHT / 2}
						r={3}
						fill="currentColor"
					/>
				</svg>
				<p
					className={
						compact
							? "sr-only"
							: "text-[0.6875rem] text-muted-foreground"
					}
				>
					Solo hay una medición esta semana
				</p>
			</div>
		);
	}

	const values = finitePoints.map((point) => point.levelMeters);
	const minVal = Math.min(...values);
	const maxVal = Math.max(...values);
	const latestVal = values[values.length - 1];

	const timestamps = finitePoints.map((point) => Date.parse(point.observedAt));
	const allTimestampsFinite = timestamps.every((ts) => Number.isFinite(ts));
	const minTs = allTimestampsFinite ? Math.min(...timestamps) : 0;
	const maxTs = allTimestampsFinite ? Math.max(...timestamps) : 0;
	const useTimestamps = allTimestampsFinite && maxTs > minTs;

	const plotWidth = SVG_WIDTH - PAD_X * 2;
	const plotHeight = SVG_HEIGHT - PAD_Y * 2;

	const coords = finitePoints.map((point, index) => {
		const xRatio = useTimestamps
			? (timestamps[index] - minTs) / (maxTs - minTs)
			: index / (finitePoints.length - 1);
		const x = PAD_X + xRatio * plotWidth;
		const y =
			maxVal === minVal
				? SVG_HEIGHT / 2
				: PAD_Y + (1 - (point.levelMeters - minVal) / (maxVal - minVal)) * plotHeight;
		return {
			x: Number(x.toFixed(2)),
			y: Number(y.toFixed(2)),
		};
	});

	const polylinePoints = coords.map((pt) => `${pt.x},${pt.y}`).join(" ");
	const lastPoint = coords[coords.length - 1];

	let alertLineY: number | null = null;
	if (
		typeof alertLevelMeters === "number" &&
		Number.isFinite(alertLevelMeters) &&
		maxVal > minVal &&
		alertLevelMeters >= minVal &&
		alertLevelMeters <= maxVal
	) {
		alertLineY = Number(
			(
				PAD_Y +
				(1 - (alertLevelMeters - minVal) / (maxVal - minVal)) * plotHeight
			).toFixed(2),
		);
	}

	const summaryLabel = `Últimos 7 días en ${stationName}: mínimo ${formatMeters(minVal)}, máximo ${formatMeters(maxVal)}, último ${formatMeters(latestVal)}`;

	return (
		<svg
			role="img"
			aria-label={summaryLabel}
			viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
			preserveAspectRatio="none"
			className="h-8 w-full overflow-visible text-primary"
		>
			{alertLineY !== null && (
				<line
					x1={PAD_X}
					y1={alertLineY}
					x2={SVG_WIDTH - PAD_X}
					y2={alertLineY}
					stroke="#d97706"
					strokeOpacity={0.6}
					strokeWidth={1}
					strokeDasharray="3 2"
					vectorEffect="non-scaling-stroke"
				/>
			)}
			<polyline
				fill="none"
				stroke="currentColor"
				strokeWidth={2}
				strokeLinecap="round"
				strokeLinejoin="round"
				vectorEffect="non-scaling-stroke"
				points={polylinePoints}
			/>
			<circle cx={lastPoint.x} cy={lastPoint.y} r={2.5} fill="currentColor" />
		</svg>
	);
}
