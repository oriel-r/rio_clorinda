import {
	type KeyboardEvent,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import IconExpandLess from "~icons/material-symbols/expand-less-rounded";
import IconExpandMore from "~icons/material-symbols/expand-more-rounded";
import IconTrendingDown from "~icons/material-symbols/trending-down-rounded";
import IconTrendingFlat from "~icons/material-symbols/trending-flat-rounded";
import IconTrendingUp from "~icons/material-symbols/trending-up-rounded";
import IconWarning from "~icons/material-symbols/warning-rounded";
import {
	formatMeters,
	formatObservationShort,
	formatObservationTime,
	formatRelativeTime,
	formatSignedMeters,
} from "@/features/hydrometry/hydrometry.format";
import type { HudExclusionRect } from "@/features/hydrometry/hydrometry.geometry";
import {
	FLOOD_STATUS_META,
	RIVER_LABELS,
	SYNC_STATUS_META,
	TREND_DIRECTION_LABELS,
} from "@/features/hydrometry/hydrometry.labels";
import {
	buildRiverLevelRows,
	compareToReferenceLevel,
	getDailyTrendSummary,
	getRemainingLevelRows,
	getReferenceLevelsForStation,
	getUpstreamRow,
	HERO_STATION_ID,
	RIVER_LEVEL_SECTION_ORDER,
	type RiverLevelRow,
	selectHeroStation,
} from "@/features/hydrometry/river-levels";
import { cn } from "@/lib/utils";
import type {
	HydrometryReferenceLevel,
	HydrometryStationSnapshot,
	HydrometryUpstreamTrend,
	RiverId,
	TrendDirection,
} from "../../../../shared/api";

export interface RiverLevelsPanelProps {
	upstreamTrends: readonly HydrometryUpstreamTrend[];
	referenceLevels?: readonly HydrometryReferenceLevel[];
	stations?: readonly HydrometryStationSnapshot[];
	isLoading: boolean;
	isError: boolean;
	errorMessage: string | null;
	lastSuccessfulSyncAt: string | null;
	onSelectStation: (stationId: string) => void;
	onBoundsChange?: (rect: HudExclusionRect | null) => void;
	onExpandedChange?: (expanded: boolean) => void;
	compact?: boolean;
	defaultExpanded?: boolean;
	visibleStationIds?: ReadonlySet<string> | readonly string[];
	activeRiver?: RiverId;
	onActiveRiverChange?: (river: RiverId) => void;
}

export type UpstreamTrendPanelProps = RiverLevelsPanelProps;

function TrendDirectionIcon({
	direction,
}: {
	direction: TrendDirection | null;
}) {
	switch (direction) {
		case "rising":
			return <IconTrendingUp className="size-4 shrink-0" aria-hidden="true" />;
		case "falling":
			return (
				<IconTrendingDown className="size-4 shrink-0" aria-hidden="true" />
			);
		case "steady":
		default:
			return (
				<IconTrendingFlat className="size-4 shrink-0" aria-hidden="true" />
			);
	}
}

export interface RiverLevelsListProps {
	upstreamTrends: readonly HydrometryUpstreamTrend[];
	referenceLevels?: readonly HydrometryReferenceLevel[];
	stations?: readonly HydrometryStationSnapshot[];
	isLoading: boolean;
	isError: boolean;
	errorMessage: string | null;
	lastSuccessfulSyncAt: string | null;
	onSelectStation: (stationId: string) => void;
	compact?: boolean;
	visibleStationIds?: ReadonlySet<string> | readonly string[];
	activeRiver?: RiverId;
	onActiveRiverChange?: (river: RiverId) => void;
}

export type UpstreamTrendListProps = RiverLevelsListProps;

interface LevelCardSummary {
	latestText: string;
	directionLabel: string | null;
	comparisonText: string | null;
	observedText: string;
}

function getLevelCardSummary(row: RiverLevelRow): LevelCardSummary {
	const { station, trend } = row;
	const reading = station.reading ?? null;
	const hasOutOfWindowReading =
		trend !== null &&
		trend.points.length === 0 &&
		trend.latestLevelMeters === null &&
		reading !== null;
	const directionLabel = trend?.trendDirection
		? TREND_DIRECTION_LABELS[trend.trendDirection]
		: trend
			? "Sin comparación esta semana"
			: null;
	const latestText = hasOutOfWindowReading
		? formatMeters(reading.levelMeters, "S/D")
		: formatMeters(trend?.latestLevelMeters ?? reading?.levelMeters, "S/D");
	const comparisonText =
		trend?.deltaMeters != null
			? `En la semana: ${formatSignedMeters(trend.deltaMeters, "—")}`
			: reading?.dailyDeltaMeters != null
				? `Desde ayer: ${formatSignedMeters(reading.dailyDeltaMeters, "—")}`
				: null;
	const observedText = row.observedAt
		? formatObservationShort(
				row.observedAt,
				row.observationTimePrecision ?? "instant",
			)
		: "Sin medición";
	return { latestText, directionLabel, comparisonText, observedText };
}

function RiverLevelCard({
	row,
	onSelectStation,
}: {
	row: RiverLevelRow;
	onSelectStation: (stationId: string) => void;
}) {
	const { station, trend } = row;
	const reading = station.reading ?? null;
	const { latestText, directionLabel, comparisonText, observedText } =
		getLevelCardSummary(row);
	const syncStatus = station.syncStatus;
	const syncMeta =
		syncStatus === "stale" || syncStatus === "error"
			? SYNC_STATUS_META[syncStatus]
			: null;
	const floodStatus = reading?.floodStatus ?? null;
	const floodMeta = floodStatus ? FLOOD_STATUS_META[floodStatus] : null;
	const visibilityLabel =
		row.isVisibleOnMap === null
			? null
			: row.isVisibleOnMap
				? "En el mapa ahora"
				: "Fuera del mapa";
	const observedFullText = row.observedAt
		? `medido el ${formatObservationTime(row.observedAt, row.observationTimePrecision ?? "instant")}`
		: "sin medición";
	const ariaLabel = [
		row.displayName,
		RIVER_LABELS[row.river],
		`nivel ${latestText}`,
		observedFullText,
		directionLabel,
		comparisonText,
		row.zoneLabel,
		visibilityLabel,
		floodMeta?.label,
		trend?.floodRiseApproaching ? "Ojo: viene la crecida" : null,
		syncMeta?.label,
	]
		.filter(Boolean)
		.join(", ");

	return (
		<li className="min-w-0">
			<button
				type="button"
				data-testid={`level-card-${station.id}`}
				aria-label={ariaLabel}
				onClick={() => onSelectStation(station.id)}
				className="flex h-full w-full touch-manipulation flex-col gap-0.5 rounded-xl border border-border bg-card/80 p-2.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-muted/80"
			>
				<span className="flex items-start justify-between gap-1">
					<span className="line-clamp-2 min-w-0 flex-1 text-xs leading-tight font-semibold text-foreground">
						{row.displayName}
					</span>
					<span className="flex shrink-0 items-center gap-1 pt-px">
						{trend?.floodRiseApproaching && (
							<span className="text-amber-600 dark:text-amber-400">
								<IconWarning className="size-4" aria-hidden="true" />
							</span>
						)}
						{syncMeta && (
							<span
								aria-hidden="true"
								className={cn(
									"size-2 rounded-full",
									syncStatus === "error"
										? "bg-destructive"
										: "bg-amber-500",
								)}
							/>
						)}
					</span>
				</span>
				<span className="flex items-center gap-1.5 text-muted-foreground">
					{floodMeta && (
						<span
							aria-hidden="true"
							className="size-2 shrink-0 rounded-full"
							style={{ backgroundColor: floodMeta.colorHex }}
						/>
					)}
					<span className="text-base font-bold text-foreground tabular-nums">
						{latestText}
					</span>
					{trend && <TrendDirectionIcon direction={trend.trendDirection} />}
				</span>
				<span className="text-xs leading-tight text-muted-foreground tabular-nums">
					{observedText}
				</span>
			</button>
		</li>
	);
}

function HeroLevelCard({
	row,
	isFallback,
	contextRiver,
	referenceMarks,
	selectedMark,
	onSelectReference,
	onSelectStation,
}: {
	row: RiverLevelRow;
	isFallback: boolean;
	contextRiver: RiverId;
	referenceMarks: readonly HydrometryReferenceLevel[];
	selectedMark: HydrometryReferenceLevel | undefined;
	onSelectReference: (referenceId: string) => void;
	onSelectStation: (stationId: string) => void;
}) {
	const { station } = row;
	const reading = station.reading ?? null;
	const { latestText, observedText } = getLevelCardSummary(row);
	const dailyTrend = getDailyTrendSummary(station);
	const dailyDirectionLabel = dailyTrend.direction
		? TREND_DIRECTION_LABELS[dailyTrend.direction]
		: null;
	const dailyText =
		dailyTrend.deltaMeters !== null && dailyDirectionLabel
			? `${dailyDirectionLabel} · ${formatSignedMeters(dailyTrend.deltaMeters, "—")} en 24 h`
			: "Variación en 24 h: S/D";
	const dailyDeltaText =
		dailyTrend.deltaMeters !== null
			? `${formatSignedMeters(dailyTrend.deltaMeters, "—")} en 24 h`
			: "Variación en 24 h: S/D";
	const floodMeta = reading?.floodStatus
		? FLOOD_STATUS_META[reading.floodStatus]
		: null;
	const syncMeta =
		station.syncStatus === "stale" || station.syncStatus === "error"
			? SYNC_STATUS_META[station.syncStatus]
			: null;
	const referenceComparison =
		selectedMark && !isFallback
			? compareToReferenceLevel(reading?.levelMeters, selectedMark)
			: null;
	const referenceComparisonText =
		referenceComparison === null || referenceComparison.deltaMeters === null
			? isFallback
				? "escala PNA"
				: "Actual S/D"
			: referenceComparison.state === "below"
				? `Faltan ${formatMeters(Math.abs(referenceComparison.deltaMeters))}`
				: referenceComparison.state === "above"
					? `Superado por ${formatMeters(referenceComparison.deltaMeters)}`
					: "Igualado";
	const floodStatus = reading?.floodStatus ?? null;
	const showFloodBadgeText =
		floodStatus !== null && floodStatus !== "normal" && floodStatus !== "unknown";
	const observedFullText = row.observedAt
		? `medido el ${formatObservationTime(row.observedAt, row.observationTimePrecision ?? "instant")}`
		: "sin medición";
	const ariaLabel = [
		row.displayName,
		row.zoneLabel,
		RIVER_LABELS[row.river],
		`nivel ${latestText}`,
		observedFullText,
		dailyText,
		floodMeta?.label,
		isFallback ? "PNA sin dato, mostrando escala SAT" : null,
		syncMeta?.label,
	]
		.filter(Boolean)
		.join(", ");

	return (
		<section
			aria-label={`Nivel destacado en Clorinda: ${row.displayName}`}
			className="overflow-hidden rounded-xl border border-border bg-card/80"
		>
			<button
				type="button"
				data-testid={`hero-level-card-${station.id}`}
				aria-label={ariaLabel}
				onClick={() => onSelectStation(station.id)}
				className="flex w-full touch-manipulation flex-col gap-1 px-2.5 py-2 text-left transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-muted/80"
			>
				<span className="flex items-center justify-between gap-2">
					<span className="min-w-0 text-sm leading-tight font-semibold text-foreground">
						{row.displayName}
						{contextRiver === "pilcomayo" && (
							<span className="font-normal text-muted-foreground">
								{" "}
								· Paraguay
							</span>
						)}
						{isFallback && (
							<span className="font-medium text-amber-700 dark:text-amber-300">
								{" "}
								· PNA S/D
							</span>
						)}
					</span>
					<span className="flex shrink-0 items-center gap-1.5">
						{syncMeta && (
							<span
								aria-hidden="true"
								className={cn(
									"size-2 rounded-full",
									station.syncStatus === "error"
										? "bg-destructive"
										: "bg-amber-500",
								)}
							/>
						)}
						{floodMeta &&
							(showFloodBadgeText ? (
								<span
									className={cn(
										"inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
										floodMeta.badgeClass,
									)}
								>
									{floodMeta.label}
								</span>
							) : (
								<span
									aria-hidden="true"
									className="size-2 rounded-full"
									style={{ backgroundColor: floodMeta.colorHex }}
								/>
							))}
					</span>
				</span>
				<span className="flex flex-wrap items-end gap-x-2 gap-y-0.5">
					<span className="text-2xl leading-none font-bold text-foreground tabular-nums">
						{latestText}
					</span>
					<span className="flex items-center gap-1 pb-0.5 text-xs font-medium text-foreground tabular-nums">
						<TrendDirectionIcon direction={dailyTrend.direction} />
						{dailyDeltaText}
					</span>
					<span className="pb-0.5 text-xs leading-tight text-muted-foreground tabular-nums">
						{observedText}
					</span>
				</span>
			</button>
			{referenceMarks.length > 0 && selectedMark && (
				<div
					className="space-y-1.5 border-t border-border px-2.5 py-2"
					data-testid="reference-comparator"
				>
					<div
						role="group"
						aria-label="Referencia histórica"
						className="grid grid-cols-4 gap-1 rounded-full bg-muted p-1"
					>
						{referenceMarks.map((mark) => {
							const isSelected = mark.id === selectedMark.id;
							return (
								<button
									key={mark.id}
									type="button"
									data-testid={`reference-chip-${mark.label}`}
									aria-pressed={isSelected}
									onClick={() => onSelectReference(mark.id)}
									className={cn(
										"min-h-11 touch-manipulation rounded-full px-2 py-1.5 text-sm font-medium tabular-nums focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 motion-safe:transition-[color,background-color,box-shadow] motion-safe:duration-200",
										isSelected
											? "bg-background text-foreground shadow-sm"
											: "text-muted-foreground hover:text-foreground",
									)}
								>
									{mark.label}
								</button>
							);
						})}
					</div>
					<p
						data-testid="reference-comparison"
						className="flex items-center justify-between gap-2 text-xs tabular-nums"
					>
						<span className="truncate text-muted-foreground">
							{selectedMark.label} ·{" "}
							{formatMeters(selectedMark.levelMeters)}
						</span>
						<span className="shrink-0 font-semibold text-foreground">
							{referenceComparisonText}
						</span>
					</p>
				</div>
			)}
		</section>
	);
}

function UpstreamLevelCard({
	row,
	onSelectStation,
}: {
	row: RiverLevelRow;
	onSelectStation: (stationId: string) => void;
}) {
	const { station, trend } = row;
	const reading = station.reading ?? null;
	const { latestText, directionLabel, comparisonText, observedText } =
		getLevelCardSummary(row);
	const floodStatus = reading?.floodStatus ?? null;
	const floodMeta = floodStatus ? FLOOD_STATUS_META[floodStatus] : null;
	const syncMeta =
		station.syncStatus === "stale" || station.syncStatus === "error"
			? SYNC_STATUS_META[station.syncStatus]
			: null;
	const shortDeltaText =
		trend?.deltaMeters != null
			? `${formatSignedMeters(trend.deltaMeters, "—")} en 7 días`
			: reading?.dailyDeltaMeters != null
				? `${formatSignedMeters(reading.dailyDeltaMeters, "—")} en 24 h`
				: null;
	const observedFullText = row.observedAt
		? `medido el ${formatObservationTime(row.observedAt, row.observationTimePrecision ?? "instant")}`
		: "sin medición";
	const ariaLabel = [
		row.displayName,
		"Aguas arriba",
		RIVER_LABELS[row.river],
		`nivel ${latestText}`,
		observedFullText,
		directionLabel,
		comparisonText,
		trend?.floodRiseApproaching ? "Ojo: viene la crecida" : null,
		floodMeta?.label,
		syncMeta?.label,
	]
		.filter(Boolean)
		.join(", ");

	return (
		<button
			type="button"
			data-testid={`upstream-card-${station.id}`}
			aria-label={ariaLabel}
			onClick={() => onSelectStation(station.id)}
			className="flex w-full touch-manipulation flex-col gap-1 rounded-xl border border-border bg-card/80 px-2.5 py-2 text-left transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-muted/80"
		>
			<span className="flex items-center justify-between gap-2">
				<span className="min-w-0 truncate text-sm leading-tight font-semibold text-foreground">
					<span className="font-normal text-muted-foreground">
						Aguas arriba ·
					</span>{" "}
					{row.displayName}
				</span>
				<span className="flex shrink-0 items-center gap-1.5">
					{syncMeta && (
						<span
							aria-hidden="true"
							className={cn(
								"size-2 rounded-full",
								station.syncStatus === "error"
									? "bg-destructive"
									: "bg-amber-500",
							)}
						/>
					)}
					{trend?.floodRiseApproaching && (
						<span className="text-amber-600 dark:text-amber-400">
							<IconWarning className="size-4" aria-hidden="true" />
						</span>
					)}
				</span>
			</span>
			<span className="flex flex-wrap items-end gap-x-2 gap-y-0.5">
				<span className="text-xl leading-none font-bold text-foreground tabular-nums">
					{latestText}
				</span>
				<span className="flex items-center gap-1 pb-0.5 text-xs font-medium text-foreground tabular-nums">
					<TrendDirectionIcon direction={trend?.trendDirection ?? null} />
					{shortDeltaText ?? directionLabel}
				</span>
				<span className="pb-0.5 text-xs leading-tight text-muted-foreground tabular-nums">
					{observedText}
				</span>
			</span>
		</button>
	);
}

export function RiverLevelsList({
	upstreamTrends,
	referenceLevels,
	stations,
	isLoading,
	isError,
	errorMessage,
	lastSuccessfulSyncAt,
	onSelectStation,
	visibleStationIds,
	activeRiver: controlledRiver,
	onActiveRiverChange,
}: RiverLevelsListProps) {
	const [uncontrolledRiver, setUncontrolledRiver] = useState<RiverId>("paraguay");
	const [transitionDirection, setTransitionDirection] = useState(1);
	const [selectedReferenceId, setSelectedReferenceId] = useState<string | null>(
		null,
	);
	const [showAllMeasurements, setShowAllMeasurements] = useState(false);
	const activeRiver = controlledRiver ?? uncontrolledRiver;
	const tabsBaseId = useId().replace(/:/g, "");
	const tabRefs = useRef(new Map<RiverId, HTMLButtonElement | null>());

	const sections = useMemo(
		() =>
			buildRiverLevelRows({
				stations: stations ?? [],
				upstreamTrends,
				visibleStationIds: visibleStationIds ?? null,
			}),
		[stations, upstreamTrends, visibleStationIds],
	);
	const rowCount = sections.reduce(
		(total, section) => total + section.rows.length,
		0,
	);
	const effectiveRiver =
		sections.find((section) => section.river === activeRiver)?.river ??
		sections[0]?.river;
	const activeSection = sections.find(
		(section) => section.river === effectiveRiver,
	);

	const heroSelection = useMemo(
		() => selectHeroStation(stations ?? []),
		[stations],
	);
	const heroRow = heroSelection
		? sections
				.flatMap((section) => section.rows)
				.find((row) => row.station.id === heroSelection.station.id)
		: undefined;
	const heroMarks = useMemo(
		() => getReferenceLevelsForStation(referenceLevels, HERO_STATION_ID),
		[referenceLevels],
	);
	const selectedMark =
		heroMarks.find((mark) => mark.id === selectedReferenceId) ?? heroMarks[0];

	const handleSelectRiver = (river: RiverId) => {
		const availableRivers = RIVER_LEVEL_SECTION_ORDER.filter((candidate) =>
			sections.some((section) => section.river === candidate),
		);
		const currentIndex = effectiveRiver
			? availableRivers.indexOf(effectiveRiver)
			: -1;
		const nextIndex = availableRivers.indexOf(river);
		if (currentIndex >= 0 && nextIndex >= 0 && nextIndex !== currentIndex) {
			setTransitionDirection(nextIndex > currentIndex ? 1 : -1);
		}
		setUncontrolledRiver(river);
		onActiveRiverChange?.(river);
	};

	const handleTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (!effectiveRiver || sections.length === 0) {
			return;
		}
		const availableRivers = RIVER_LEVEL_SECTION_ORDER.filter((river) =>
			sections.some((section) => section.river === river),
		);
		const currentIndex = availableRivers.indexOf(effectiveRiver);
		if (currentIndex < 0) {
			return;
		}
		let nextIndex: number;
		switch (event.key) {
			case "ArrowRight":
				nextIndex = (currentIndex + 1) % availableRivers.length;
				break;
			case "ArrowLeft":
				nextIndex =
					(currentIndex - 1 + availableRivers.length) %
					availableRivers.length;
				break;
			case "Home":
				nextIndex = 0;
				break;
			case "End":
				nextIndex = availableRivers.length - 1;
				break;
			default:
				return;
		}
		const nextRiver = availableRivers[nextIndex];
		if (!nextRiver) {
			return;
		}
		event.preventDefault();
		handleSelectRiver(nextRiver);
		tabRefs.current.get(nextRiver)?.focus();
	};

	return (
		<>
			{isLoading && rowCount === 0 ? (
				<p role="status" className="text-xs text-muted-foreground">
					Cargando niveles…
				</p>
			) : isError && rowCount === 0 ? (
				<p
					role="alert"
					className="rounded-xl border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive dark:text-red-200"
				>
					{errorMessage ?? "No se pudo obtener el estado hidrométrico actual."}
				</p>
			) : rowCount === 0 || !activeSection || !effectiveRiver ? (
				<p role="status" className="text-xs text-muted-foreground">
					Sin datos de niveles por ahora.
				</p>
			) : (
				<div className="space-y-2">
					{lastSuccessfulSyncAt && (
						<p
							data-testid="levels-last-sync"
							className="px-1 text-xs text-muted-foreground"
						>
							Actualizado {formatRelativeTime(lastSuccessfulSyncAt)}
						</p>
					)}
					<div
						role="tablist"
						aria-label="Ríos"
						className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1"
						onKeyDown={handleTabsKeyDown}
					>
						{sections.map((section) => {
							const isSelected = section.river === effectiveRiver;
							return (
								<button
									key={section.river}
									ref={(element) => {
										tabRefs.current.set(section.river, element);
									}}
									type="button"
									role="tab"
									id={`${tabsBaseId}-tab-${section.river}`}
									data-testid={`river-tab-${section.river}`}
									aria-selected={isSelected}
									aria-controls={`${tabsBaseId}-panel-${section.river}`}
									tabIndex={isSelected ? 0 : -1}
									onClick={() => handleSelectRiver(section.river)}
									className={cn(
										"min-h-11 touch-manipulation rounded-full px-3 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 motion-safe:transition-[color,background-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out",
										isSelected
											? "bg-background text-foreground shadow-sm"
											: "text-muted-foreground hover:text-foreground",
									)}
								>
									{RIVER_LABELS[section.river]}
								</button>
							);
						})}
					</div>

					<div className="relative grid">
						{sections.map((section) => {
							const isSelected = section.river === effectiveRiver;
							const upstreamRow = getUpstreamRow(section);
							const remainingRows = getRemainingLevelRows(
								section,
								heroSelection?.station.id,
							);
							const detailsId = `${tabsBaseId}-details-${section.river}`;
							return (
								<div
									key={section.river}
									role="tabpanel"
									id={`${tabsBaseId}-panel-${section.river}`}
									data-testid={`river-panel-${section.river}`}
									data-state={isSelected ? "active" : "inactive"}
									aria-labelledby={`${tabsBaseId}-tab-${section.river}`}
									aria-hidden={!isSelected}
									inert={!isSelected}
									className={cn(
										"col-start-1 row-start-1 motion-safe:transition-[opacity,transform,visibility] motion-safe:duration-300 motion-safe:ease-out",
										isSelected
											? "visible translate-x-0 opacity-100"
											: cn(
													"pointer-events-none invisible opacity-0",
													transitionDirection > 0
														? "translate-x-3"
														: "-translate-x-3",
												),
									)}
								>
									<div className="space-y-2">
										{isSelected && heroRow && heroSelection && (
											<HeroLevelCard
												row={heroRow}
												isFallback={heroSelection.isFallback}
												contextRiver={section.river}
												referenceMarks={heroMarks}
												selectedMark={selectedMark}
												onSelectReference={setSelectedReferenceId}
												onSelectStation={onSelectStation}
											/>
										)}
										{upstreamRow && (
											<UpstreamLevelCard
												row={upstreamRow}
												onSelectStation={onSelectStation}
											/>
										)}
										{remainingRows.length > 0 && (
											<>
												<button
													type="button"
													data-testid={`toggle-all-measurements-${section.river}`}
													aria-expanded={showAllMeasurements}
													aria-controls={detailsId}
													onClick={() =>
														setShowAllMeasurements((current) => !current)
													}
													className="flex min-h-11 w-full touch-manipulation items-center justify-between gap-2 rounded-xl border border-border bg-muted/60 px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-muted"
												>
													{showAllMeasurements
														? "Ver menos"
														: `Ver más (${remainingRows.length})`}
													{showAllMeasurements ? (
														<IconExpandLess
															className="size-5 shrink-0"
															aria-hidden="true"
														/>
													) : (
														<IconExpandMore
															className="size-5 shrink-0"
															aria-hidden="true"
														/>
													)}
												</button>
												{showAllMeasurements && (
													<ul
														id={detailsId}
														className="grid grid-cols-2 gap-2"
													>
														{remainingRows.map((row) => (
															<RiverLevelCard
																key={row.station.id}
																row={row}
																onSelectStation={onSelectStation}
															/>
														))}
													</ul>
												)}
											</>
										)}
									</div>
								</div>
							);
						})}
					</div>
				</div>
			)}
		</>
	);
}

export const UpstreamTrendList = RiverLevelsList;

export function RiverLevelsPanel({
	upstreamTrends,
	referenceLevels,
	stations,
	isLoading,
	isError,
	errorMessage,
	lastSuccessfulSyncAt,
	onSelectStation,
	onBoundsChange,
	onExpandedChange,
	compact = false,
	defaultExpanded = true,
	visibleStationIds,
	activeRiver,
	onActiveRiverChange,
}: RiverLevelsPanelProps) {
	const [expanded, setExpanded] = useState(defaultExpanded);
	const listId = useId();
	const asideRef = useRef<HTMLElement | null>(null);

	const levelCount = (stations?.length ?? 0) + upstreamTrends.length;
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
			const viewportWidth =
				typeof window === "undefined" ? 380 : window.innerWidth;
			const maxPanelWidth = Math.max(380, viewportWidth);
			const looksLikeMeasuredPanel =
				Number.isFinite(rect.width) &&
				Number.isFinite(rect.height) &&
				rect.width > 0 &&
				rect.height > 0 &&
				rect.width <= maxPanelWidth &&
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
	}, [activeRiver, expanded, isError, isLoading, levelCount, onBoundsChange]);

	return (
		<aside
			ref={asideRef}
			aria-label="Niveles del río"
			data-compact={compact ? "true" : undefined}
			className={cn(
				"pointer-events-auto fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] left-[max(0.75rem,env(safe-area-inset-left,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))] z-20 flex max-h-[min(22rem,55dvh)] flex-col overflow-hidden rounded-2xl border border-border bg-background/90 text-foreground shadow-md backdrop-blur-md sm:right-auto sm:max-h-[calc(100dvh-8rem)] sm:w-80",
				compact &&
					(expanded
						? "right-auto w-[min(20rem,calc(100dvw-1.5rem))]"
						: "right-auto w-auto"),
			)}
		>
			<div
				className={cn(
					"flex shrink-0 items-center justify-between gap-2 p-3",
					compact && "py-1.5 pr-1.5 pl-3",
				)}
			>
				<h2
					className={cn(
						"min-w-0 flex-1 text-sm font-semibold text-balance text-foreground",
						compact && "whitespace-nowrap",
					)}
				>
					Niveles del río
				</h2>
				<button
					type="button"
					aria-expanded={expanded}
					aria-controls={listId}
					aria-label={
						expanded
							? "Contraer panel de niveles"
							: "Expandir panel de niveles"
					}
					onClick={() => {
						const next = !expanded;
						setExpanded(next);
						onExpandedChange?.(next);
					}}
					className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-xl border border-transparent text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
				>
					{expanded ? (
						<IconExpandLess className="size-5" aria-hidden="true" />
					) : (
						<IconExpandMore className="size-5" aria-hidden="true" />
					)}
				</button>
			</div>

			{expanded && (
				<div
					id={listId}
					className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] [scrollbar-width:thin]"
				>
					<RiverLevelsList
						upstreamTrends={upstreamTrends}
						referenceLevels={referenceLevels}
						stations={stations}
						isLoading={isLoading}
						isError={isError}
						errorMessage={errorMessage}
						lastSuccessfulSyncAt={lastSuccessfulSyncAt}
						onSelectStation={onSelectStation}
						compact={compact}
						visibleStationIds={visibleStationIds}
						activeRiver={activeRiver}
						onActiveRiverChange={onActiveRiverChange}
					/>
				</div>
			)}
		</aside>
	);
}

export const UpstreamTrendPanel = RiverLevelsPanel;
