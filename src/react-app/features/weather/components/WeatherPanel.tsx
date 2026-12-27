import {
	type KeyboardEvent,
	type TransitionEvent,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import IconAir from "~icons/material-symbols/air-rounded";
import IconChevronRight from "~icons/material-symbols/chevron-right-rounded";
import IconExpandLess from "~icons/material-symbols/expand-less-rounded";
import IconExpandMore from "~icons/material-symbols/expand-more-rounded";
import IconOpenInNew from "~icons/material-symbols/open-in-new-rounded";
import IconWarning from "~icons/material-symbols/warning-rounded";
import IconWaterDrop from "~icons/material-symbols/water-drop-rounded";
import { formatRelativeTime } from "@/features/hydrometry/hydrometry.format";
import {
	formatAlertDayWindow,
	formatAlertSummaryTiming,
	formatAlertWindow,
	formatForecastDayLabel,
	formatMm,
	formatProbabilityPct,
	formatTempC,
	formatWindKmh,
} from "@/features/weather/weather.format";
import {
	ALERT_AGENCY_LABELS,
	ALERT_SEVERITY_META,
	getWmoCodeMeta,
	RAINFALL_SOURCE_LABELS,
	WEATHER_CITY_LABELS,
} from "@/features/weather/weather.labels";
import { cn } from "@/lib/utils";
import {
	type ForecastDayAlertGroup,
	getHighestAlertSeverity,
	getWeatherCityTimezone,
	groupWeatherAlertsByForecastDay,
	selectActiveWeatherAlerts,
	WEATHER_CITY_IDS,
	type WeatherAlert,
	type WeatherCityId,
	type WeatherCitySnapshot,
} from "../../../../shared/api";

export interface WeatherCitiesContentProps {
	cities: readonly WeatherCitySnapshot[];
	isLoading: boolean;
	isError: boolean;
	errorMessage: string | null;
	lastSuccessfulSyncAt: string | null;
	activeCity?: WeatherCityId;
	onActiveCityChange?: (city: WeatherCityId) => void;
	compact?: boolean;
}

export interface WeatherPanelProps extends WeatherCitiesContentProps {
	expanded?: boolean;
	defaultExpanded?: boolean;
	onExpandedChange?: (expanded: boolean) => void;
	stacked?: boolean;
}

function WeatherAlertBanner({
	alert,
	nowMs,
	timezone,
}: {
	alert: WeatherAlert;
	nowMs: number;
	timezone: string;
}) {
	const meta = ALERT_SEVERITY_META[alert.severity];
	const agencyLabel = ALERT_AGENCY_LABELS[alert.agency];
	const summaryTiming = formatAlertSummaryTiming(
		alert.startsAt,
		alert.expiresAt,
		nowMs,
		timezone,
	);
	const windowText = formatAlertWindow(
		alert.startsAt,
		alert.expiresAt,
		nowMs,
		timezone,
	);

	return (
		<details
			data-testid={`weather-alert-${alert.id}`}
			className={cn(
				"weather-disclosure group overflow-hidden rounded-2xl border text-sm",
				meta.containerClass,
			)}
		>
			<summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 font-semibold select-none [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2">
				<IconChevronRight
					className="size-4 shrink-0 transition-transform duration-200 group-open:rotate-90"
					aria-hidden="true"
				/>
				<IconWarning
					className={cn("size-4 shrink-0", meta.iconClass)}
					aria-hidden="true"
				/>
				<span className="min-w-0 flex-1 leading-tight">
					<span className="block">{alert.title}</span>
					{summaryTiming && (
						<span className="mt-0.5 block text-[11px] font-medium opacity-80 tabular-nums">
							{summaryTiming}
						</span>
					)}
				</span>
				<span
					className={cn(
						"shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-tight",
						meta.badgeClass,
					)}
				>
					{agencyLabel}
				</span>
			</summary>
			<div className="space-y-1.5 border-t border-current/15 px-3 py-2 text-xs leading-snug">
				{alert.description && <p>{alert.description}</p>}
				{windowText && (
					<p className="font-medium opacity-85 tabular-nums">{windowText}</p>
				)}
				{alert.sourceUrl && (
					<a
						href={alert.sourceUrl}
						target="_blank"
						rel="noreferrer noopener"
						className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
					>
						Ver fuente oficial
						<IconOpenInNew className="size-3.5 shrink-0" aria-hidden="true" />
					</a>
				)}
			</div>
		</details>
	);
}

function ForecastDayAlertDetails({
	group,
	dayDateIso,
	nowMs,
	timezone,
}: {
	group: ForecastDayAlertGroup;
	dayDateIso: string;
	nowMs: number;
	timezone: string;
}) {
	const meta = ALERT_SEVERITY_META[group.severity];
	const agencyLabel = ALERT_AGENCY_LABELS[group.agency];
	const hasMixedSeverities =
		new Set(group.alerts.map((item) => item.severity)).size > 1;
	const windowItems = group.alerts
		.map((item) => ({
			id: item.id,
			severity: item.severity,
			text: formatAlertDayWindow(
				item.startsAt,
				item.expiresAt,
				dayDateIso,
				nowMs,
				timezone,
			),
		}))
		.filter((item): item is { id: string; severity: WeatherAlert["severity"]; text: string } => item.text !== null);

	return (
		<div className="space-y-1">
			<div className="flex flex-wrap items-center justify-between gap-1.5">
				<span className="inline-flex min-w-0 items-center gap-1 font-semibold leading-tight">
					<IconWarning
						className={cn("size-3.5 shrink-0", meta.iconClass)}
						aria-hidden="true"
					/>
					<span className="min-w-0">{group.title}</span>
				</span>
				<span
					className={cn(
						"shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold leading-tight",
						meta.badgeClass,
					)}
				>
					{agencyLabel}
				</span>
			</div>
			{group.description && (
				<p className="text-[11px] leading-snug opacity-90">
					{group.description}
				</p>
			)}
			{windowItems.length > 0 && (
				<ul className="space-y-0.5 text-[11px] font-medium opacity-85 tabular-nums">
					{windowItems.map((item) => (
						<li key={item.id}>
							{hasMixedSeverities
								? `${ALERT_SEVERITY_META[item.severity].label} · ${item.text}`
								: item.text}
						</li>
					))}
				</ul>
			)}
			{group.sourceUrl && (
				<a
					href={group.sourceUrl}
					target="_blank"
					rel="noreferrer noopener"
					className="inline-flex items-center gap-1 text-[11px] font-semibold underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
				>
					Ver fuente oficial
					<IconOpenInNew className="size-3 shrink-0" aria-hidden="true" />
				</a>
			)}
		</div>
	);
}

type ExtendedForecastPhase = "closed" | "entering" | "open" | "exiting";

function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

function findVerticalScrollContainer(element: HTMLElement): HTMLElement | null {
	let current = element.parentElement;
	while (current) {
		const { overflowY } = window.getComputedStyle(current);
		if (overflowY === "auto" || overflowY === "scroll") {
			return current;
		}
		current = current.parentElement;
	}
	return null;
}

const FORECAST_SCROLL_PADDING_PX = 16;
const FORECAST_EXPAND_TRACK_MS = 360;
const FORECAST_COLLAPSE_FALLBACK_MS = 340;

function alignForecastBottom(
	node: HTMLElement,
	scrollParent: HTMLElement,
): void {
	const overflowBottom =
		node.getBoundingClientRect().bottom -
		scrollParent.getBoundingClientRect().bottom +
		FORECAST_SCROLL_PADDING_PX;
	if (overflowBottom > 0) {
		scrollParent.scrollTop += overflowBottom;
	}
}

function scrollContainerToTop(
	scrollParent: HTMLElement,
	behavior: ScrollBehavior,
): void {
	if (typeof scrollParent.scrollTo === "function") {
		scrollParent.scrollTo({ top: 0, behavior });
	} else {
		scrollParent.scrollTop = 0;
	}
}

function scrollElementIntoViewBottom(node: HTMLElement | null): void {
	if (typeof window === "undefined" || !node) {
		return;
	}
	const scrollParent = findVerticalScrollContainer(node);
	if (scrollParent) {
		alignForecastBottom(node, scrollParent);
		return;
	}
	if (typeof node.scrollIntoView !== "function") {
		return;
	}
	node.scrollIntoView({
		behavior: prefersReducedMotion() ? "auto" : "smooth",
		block: "end",
	});
}

function CityWeatherBody({
	city,
	compact = false,
	isSelected = true,
	forecastPhase = "closed",
	onToggleExtendedForecast,
	onForecastCollapseEnd,
}: {
	city: WeatherCitySnapshot;
	compact?: boolean;
	isSelected?: boolean;
	forecastPhase?: ExtendedForecastPhase;
	onToggleExtendedForecast?: () => void;
	onForecastCollapseEnd?: () => void;
}) {
	const [nowMs] = useState(() => Date.now());
	const forecastSectionId = useId();
	const toggleButtonRef = useRef<HTMLButtonElement | null>(null);
	const forecastSectionRef = useRef<HTMLElement | null>(null);
	const prevForecastPhaseRef = useRef<ExtendedForecastPhase>(forecastPhase);
	const timezone = getWeatherCityTimezone(city.id);
	const current = city.current;
	const rainfall = city.rainfall;
	const condition = current ? getWmoCodeMeta(current.weatherCode) : null;
	const ConditionIcon = condition?.icon ?? null;
	const todayProb = formatProbabilityPct(
		rainfall?.forecastTodayProbabilityPct,
	);
	const tomorrowProb = formatProbabilityPct(
		rainfall?.forecastTomorrowProbabilityPct,
	);
	const allAlerts = city.forecastAlerts ?? city.alerts;
	const activeBannerAlerts = selectActiveWeatherAlerts(allAlerts, nowMs, {
		filterExpired: false,
	});
	const alertsByDay = groupWeatherAlertsByForecastDay(
		allAlerts,
		city.dailyForecast.map((day) => day.date),
		timezone,
		nowMs,
	);
	const isForecastOpen =
		forecastPhase === "entering" || forecastPhase === "open";
	const isForecastExpandedVisual = forecastPhase === "open";
	const isForecastMounted = !compact || forecastPhase !== "closed";
	const forecastAlertGroups = city.dailyForecast.flatMap(
		(day) => alertsByDay.get(day.date) ?? [],
	);
	const forecastAlertDaysCount = city.dailyForecast.filter(
		(day) => (alertsByDay.get(day.date)?.length ?? 0) > 0,
	).length;
	const highestForecastSeverity =
		getHighestAlertSeverity(forecastAlertGroups);

	const handleForecastTransitionEnd = (
		event: TransitionEvent<HTMLDivElement>,
	) => {
		if (
			event.target !== event.currentTarget ||
			event.propertyName !== "grid-template-rows"
		) {
			return;
		}
		if (forecastPhase === "open" && isSelected) {
			scrollElementIntoViewBottom(forecastSectionRef.current);
		} else if (forecastPhase === "exiting") {
			onForecastCollapseEnd?.();
		}
	};

	useEffect(() => {
		const prevPhase = prevForecastPhaseRef.current;
		prevForecastPhaseRef.current = forecastPhase;
		if (!compact || !isSelected || typeof window === "undefined") {
			return;
		}

		if (forecastPhase === "open" && prevPhase !== "open") {
			const node = forecastSectionRef.current;
			const reducedMotion = prefersReducedMotion();
			const scrollParent = node ? findVerticalScrollContainer(node) : null;

			if (!node || !scrollParent || reducedMotion) {
				const rafId = window.requestAnimationFrame(() => {
					scrollElementIntoViewBottom(forecastSectionRef.current);
				});
				return () => window.cancelAnimationFrame(rafId);
			}

			const expandingEdge = node.parentElement ?? node;
			let rafId = 0;
			let stopped = false;
			const startedAt = performance.now();

			const stopTracking = () => {
				if (stopped) {
					return;
				}
				stopped = true;
				if (rafId !== 0) {
					window.cancelAnimationFrame(rafId);
					rafId = 0;
				}
				scrollParent.removeEventListener("wheel", stopTracking);
				scrollParent.removeEventListener("touchstart", stopTracking);
			};

			const trackFrame = (timestamp: number) => {
				if (stopped) {
					return;
				}
				alignForecastBottom(expandingEdge, scrollParent);
				if (timestamp - startedAt < FORECAST_EXPAND_TRACK_MS) {
					rafId = window.requestAnimationFrame(trackFrame);
				} else {
					alignForecastBottom(node, scrollParent);
					stopTracking();
				}
			};

			scrollParent.addEventListener("wheel", stopTracking, { passive: true });
			scrollParent.addEventListener("touchstart", stopTracking, {
				passive: true,
			});
			rafId = window.requestAnimationFrame(trackFrame);

			return stopTracking;
		}

		if (forecastPhase === "exiting" && prevPhase !== "exiting") {
			const anchor = toggleButtonRef.current ?? forecastSectionRef.current;
			const scrollParent = anchor ? findVerticalScrollContainer(anchor) : null;
			if (scrollParent) {
				scrollContainerToTop(
					scrollParent,
					prefersReducedMotion() ? "auto" : "smooth",
				);
			}
			return;
		}

		if (forecastPhase === "closed" && prevPhase !== "closed") {
			const anchor = toggleButtonRef.current ?? forecastSectionRef.current;
			const scrollParent = anchor ? findVerticalScrollContainer(anchor) : null;
			if (scrollParent) {
				scrollParent.scrollTop = 0;
			}
		}
	}, [compact, forecastPhase, isSelected]);

	if (!current && !rainfall && city.dailyForecast.length === 0) {
		return (
			<p role="status" className="text-xs text-muted-foreground">
				Sin datos meteorológicos para {city.name} por ahora.
			</p>
		);
	}

	const hasFeelsLike =
		current !== null && current.apparentTemperatureC !== null;
	const hasHumidity =
		current !== null && current.relativeHumidityPct !== null;

	return (
		<div className="space-y-2">
			{activeBannerAlerts.length > 0 && (
				<div className="space-y-1.5">
					{activeBannerAlerts.map((alert) => (
						<WeatherAlertBanner
							key={alert.id}
							alert={alert}
							nowMs={nowMs}
							timezone={timezone}
						/>
					))}
				</div>
			)}

			{current && condition && ConditionIcon && (
				<section
					aria-label={`Estado actual en ${city.name}`}
					className="flex items-center gap-3 rounded-2xl bg-surface-tint px-3 py-2.5 text-surface-tint-foreground"
				>
					<ConditionIcon
						className="size-10 shrink-0 text-primary"
						aria-hidden="true"
					/>
					<div className="min-w-0 flex-1">
						<div className="flex items-baseline gap-2">
							<span className="text-3xl leading-none font-bold text-foreground tabular-nums">
								{formatTempC(current.temperatureC)}
							</span>
							<span className="truncate text-sm font-medium text-foreground">
								{condition.label}
							</span>
						</div>
						{(hasFeelsLike || hasHumidity) && (
							<p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
								{hasFeelsLike && (
									<span>Sensación {formatTempC(current.apparentTemperatureC)}</span>
								)}
								{hasFeelsLike && hasHumidity && <span aria-hidden="true">·</span>}
								{hasHumidity && (
									<span>Humedad {formatProbabilityPct(current.relativeHumidityPct)}</span>
								)}
							</p>
						)}
						<p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
							<span className="inline-flex items-center gap-1">
								<IconAir className="size-3.5 shrink-0" aria-hidden="true" />
								Viento {formatWindKmh(current.windSpeedKmh)}
							</span>
							<span aria-hidden="true">·</span>
							<span>Ráfagas {formatWindKmh(current.windGustsKmh)}</span>
						</p>
					</div>
				</section>
			)}

			{rainfall && (
				<section
					aria-label={`Lluvia en ${city.name}`}
					className="grid grid-cols-2 gap-2"
				>
					<div
						data-testid={`weather-rain-fallen-${city.id}`}
						className="rounded-2xl bg-surface-tint px-3 py-2 text-surface-tint-foreground"
					>
						<p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
							<IconWaterDrop
								className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400"
								aria-hidden="true"
							/>
							Caída (24 h)
						</p>
						<p className="mt-0.5 text-xl leading-tight font-bold text-foreground tabular-nums">
							{formatMm(rainfall.fallen24hMm)}
						</p>
						<p className="mt-0.5 truncate text-[11px] text-muted-foreground">
							{RAINFALL_SOURCE_LABELS[rainfall.fallen24hSource]}
						</p>
					</div>

					<div
						data-testid={`weather-rain-forecast-${city.id}`}
						className="rounded-2xl bg-surface-tint px-3 py-2 text-surface-tint-foreground"
					>
						<p className="text-[11px] font-medium text-muted-foreground">
							A caer
						</p>
						<div className="mt-1 space-y-0.5 text-xs tabular-nums">
							<div className="flex items-baseline justify-between gap-1">
								<span className="text-muted-foreground">Hoy</span>
								<span className="font-semibold text-foreground">
									{formatMm(rainfall.forecastTodayMm)}
									{todayProb ? ` · ${todayProb}` : ""}
								</span>
							</div>
							<div className="flex items-baseline justify-between gap-1">
								<span className="text-muted-foreground">Mañana</span>
								<span className="font-semibold text-foreground">
									{formatMm(rainfall.forecastTomorrowMm)}
									{tomorrowProb ? ` · ${tomorrowProb}` : ""}
								</span>
							</div>
						</div>
					</div>
				</section>
			)}

			{city.dailyForecast.length > 0 &&
				(() => {
					const forecastSection = (
						<section
							id={compact ? undefined : forecastSectionId}
							ref={forecastSectionRef}
							aria-label={`Pronóstico de 5 días para ${city.name}`}
							className="rounded-2xl bg-surface-tint px-2 py-2 text-surface-tint-foreground"
						>
							<ul className="space-y-1">
								{city.dailyForecast.map((day, index) => {
									const meta = getWmoCodeMeta(day.weatherCode);
									const DayIcon = meta.icon;
									const prob = formatProbabilityPct(
										day.precipitationProbabilityPct,
									);
									const hasRain = day.precipitationMm > 0;
									const rainText = hasRain
										? `${formatMm(day.precipitationMm)}${prob ? ` · ${prob}` : ""}`
										: prob
											? prob
											: "—";
									const dayAlertGroups = alertsByDay.get(day.date) ?? [];
									const dayHighestSeverity =
										getHighestAlertSeverity(dayAlertGroups);

									if (dayAlertGroups.length > 0 && dayHighestSeverity) {
										const daySeverityMeta =
											ALERT_SEVERITY_META[dayHighestSeverity];
										return (
											<li key={day.date}>
												<details
													data-testid={`weather-forecast-day-alert-${day.date}`}
													className={cn(
														"weather-disclosure group overflow-hidden rounded-xl border transition-colors",
														daySeverityMeta.rowClass,
													)}
												>
													<summary className="grid min-h-11 cursor-pointer list-none grid-cols-[minmax(4.75rem,auto)_1.25rem_minmax(0,1fr)_auto] items-center gap-2 px-2 py-1.5 text-xs select-none [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2">
														<span className="inline-flex min-w-0 items-center gap-1 font-semibold">
															<IconChevronRight
																className="size-3.5 shrink-0 transition-transform duration-200 group-open:rotate-90"
																aria-hidden="true"
															/>
															<span className="truncate">
																{formatForecastDayLabel(day.date, index)}
															</span>
															<IconWarning
																className={cn(
																	"size-3.5 shrink-0",
																	daySeverityMeta.iconClass,
																)}
																aria-hidden="true"
															/>
															<span className="sr-only">
																Alerta {daySeverityMeta.label}
															</span>
														</span>
														<DayIcon
															className="size-4 shrink-0 opacity-85"
															aria-hidden="true"
														/>
														<span
															className={cn(
																"truncate tabular-nums",
																hasRain ? "font-semibold" : "opacity-80",
															)}
														>
															{rainText}
														</span>
														<span className="text-right font-semibold tabular-nums">
															<span className="font-normal opacity-75">
																{formatTempC(day.tempMinC)}
															</span>{" "}
															/ {formatTempC(day.tempMaxC)}
														</span>
													</summary>
													<div className="space-y-2 border-t border-current/15 px-2.5 py-2 text-xs leading-snug">
														{dayAlertGroups.map((group) => (
															<ForecastDayAlertDetails
																key={group.key}
																group={group}
																dayDateIso={day.date}
																nowMs={nowMs}
																timezone={timezone}
															/>
														))}
													</div>
												</details>
											</li>
										);
									}

									return (
										<li
											key={day.date}
											className="grid grid-cols-[minmax(4.75rem,auto)_1.25rem_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/50 px-2 py-1.5 text-xs last:border-b-0"
										>
											<span className="truncate font-medium text-foreground">
												{formatForecastDayLabel(day.date, index)}
											</span>
											<DayIcon
												className="size-4 shrink-0 text-muted-foreground"
												aria-hidden="true"
											/>
											<span
												className={cn(
													"truncate tabular-nums",
													hasRain
														? "font-medium text-sky-700 dark:text-sky-300"
														: "text-muted-foreground",
												)}
											>
												{rainText}
											</span>
											<span className="text-right font-semibold text-foreground tabular-nums">
												<span className="font-normal text-muted-foreground">
													{formatTempC(day.tempMinC)}
												</span>{" "}
												/ {formatTempC(day.tempMaxC)}
											</span>
										</li>
									);
								})}
							</ul>
						</section>
					);

					if (!compact) {
						return forecastSection;
					}

					return (
						<div>
							<button
								ref={toggleButtonRef}
								type="button"
								data-testid={`weather-extended-forecast-toggle-${city.id}`}
								aria-expanded={isForecastOpen}
								aria-controls={forecastSectionId}
								onClick={onToggleExtendedForecast}
								className="flex min-h-11 w-full touch-manipulation items-center justify-between gap-2 rounded-2xl bg-surface-tint px-3 py-2 text-left text-xs font-semibold text-surface-tint-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
							>
								<span className="inline-flex min-w-0 items-center gap-1.5">
									<IconExpandMore
										className={cn(
											"size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-[var(--ease-drawer)]",
											isForecastOpen && "rotate-180",
										)}
										aria-hidden="true"
									/>
									<span className="truncate">
										{isForecastOpen
											? "Ocultar pronóstico extendido"
											: "Pronóstico extendido"}
									</span>
								</span>
								{!isForecastOpen &&
									(forecastAlertDaysCount > 0 && highestForecastSeverity ? (
										<span
											className={cn(
												"inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-tight",
												ALERT_SEVERITY_META[highestForecastSeverity].badgeClass,
											)}
										>
											<IconWarning
												className={cn(
													"size-3 shrink-0",
													ALERT_SEVERITY_META[highestForecastSeverity].iconClass,
												)}
												aria-hidden="true"
											/>
											{forecastAlertDaysCount === 1
												? "1 día con alerta"
												: `${forecastAlertDaysCount} días con alerta`}
										</span>
									) : (
										<span className="shrink-0 text-[11px] font-medium text-muted-foreground">
											{city.dailyForecast.length} días
										</span>
									))}
							</button>

							{isForecastMounted && (
								<div
									id={forecastSectionId}
									data-testid={`weather-extended-forecast-panel-${city.id}`}
									data-state={isForecastExpandedVisual ? "open" : "closed"}
									aria-hidden={!isForecastExpandedVisual}
									inert={!isForecastExpandedVisual}
									onTransitionEnd={handleForecastTransitionEnd}
									className={cn(
										"grid motion-safe:transition-[grid-template-rows,opacity,margin] motion-safe:duration-300 motion-safe:ease-[var(--ease-drawer)]",
										isForecastExpandedVisual
											? "mt-2 grid-rows-[1fr] opacity-100"
											: "pointer-events-none mt-0 grid-rows-[0fr] opacity-0",
									)}
								>
									<div className="min-h-0 overflow-hidden">
										{forecastSection}
									</div>
								</div>
							)}
						</div>
					);
				})()}
		</div>
	);
}

export function WeatherCitiesContent({
	cities,
	isLoading,
	isError,
	errorMessage,
	lastSuccessfulSyncAt,
	activeCity: controlledCity,
	onActiveCityChange,
	compact = false,
}: WeatherCitiesContentProps) {
	const [uncontrolledCity, setUncontrolledCity] =
		useState<WeatherCityId>("clorinda");
	const [transitionDirection, setTransitionDirection] = useState(1);
	const [forecastPhase, setForecastPhase] =
		useState<ExtendedForecastPhase>("closed");
	const activeCity = controlledCity ?? uncontrolledCity;
	const tabsBaseId = useId().replace(/:/g, "");
	const tabRefs = useRef(new Map<WeatherCityId, HTMLButtonElement | null>());

	useEffect(() => {
		if (forecastPhase !== "entering" || typeof window === "undefined") {
			return;
		}
		let innerRaf = 0;
		const outerRaf = window.requestAnimationFrame(() => {
			innerRaf = window.requestAnimationFrame(() => {
				setForecastPhase("open");
			});
		});
		return () => {
			window.cancelAnimationFrame(outerRaf);
			window.cancelAnimationFrame(innerRaf);
		};
	}, [forecastPhase]);

	useEffect(() => {
		if (forecastPhase !== "exiting" || typeof window === "undefined") {
			return;
		}
		const timerId = window.setTimeout(() => {
			setForecastPhase("closed");
		}, FORECAST_COLLAPSE_FALLBACK_MS);
		return () => window.clearTimeout(timerId);
	}, [forecastPhase]);

	const handleToggleExtendedForecast = () => {
		setForecastPhase((prev) => {
			const isOpen = prev === "entering" || prev === "open";
			if (isOpen) {
				return prefersReducedMotion() ? "closed" : "exiting";
			}
			if (prefersReducedMotion() || prev === "exiting") {
				return "open";
			}
			return "entering";
		});
	};

	const handleForecastCollapseEnd = () => {
		setForecastPhase((prev) => (prev === "exiting" ? "closed" : prev));
	};

	const orderedCities = WEATHER_CITY_IDS.map((cityId) =>
		cities.find((city) => city.id === cityId),
	).filter((city): city is WeatherCitySnapshot => city !== undefined);

	const effectiveCityId =
		orderedCities.find((city) => city.id === activeCity)?.id ??
		orderedCities[0]?.id;

	const handleSelectCity = (cityId: WeatherCityId) => {
		const ids = orderedCities.map((city) => city.id);
		const currentIndex = effectiveCityId ? ids.indexOf(effectiveCityId) : -1;
		const nextIndex = ids.indexOf(cityId);
		if (currentIndex >= 0 && nextIndex >= 0 && nextIndex !== currentIndex) {
			setTransitionDirection(nextIndex > currentIndex ? 1 : -1);
		}
		setUncontrolledCity(cityId);
		onActiveCityChange?.(cityId);
	};

	const handleTabsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (!effectiveCityId || orderedCities.length === 0) {
			return;
		}
		const ids = orderedCities.map((city) => city.id);
		const currentIndex = ids.indexOf(effectiveCityId);
		if (currentIndex < 0) {
			return;
		}
		let nextIndex: number;
		switch (event.key) {
			case "ArrowRight":
				nextIndex = (currentIndex + 1) % ids.length;
				break;
			case "ArrowLeft":
				nextIndex = (currentIndex - 1 + ids.length) % ids.length;
				break;
			case "Home":
				nextIndex = 0;
				break;
			case "End":
				nextIndex = ids.length - 1;
				break;
			default:
				return;
		}
		const nextId = ids[nextIndex];
		if (!nextId) {
			return;
		}
		event.preventDefault();
		handleSelectCity(nextId);
		tabRefs.current.get(nextId)?.focus();
	};

	if (isLoading && orderedCities.length === 0) {
		return (
			<p role="status" className="text-xs text-muted-foreground">
				Cargando meteorología…
			</p>
		);
	}

	if (isError && orderedCities.length === 0) {
		return (
			<p
				role="alert"
				className="rounded-xl border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive dark:text-red-200"
			>
				{errorMessage ?? "No se pudo obtener el pronóstico actual."}
			</p>
		);
	}

	if (orderedCities.length === 0 || !effectiveCityId) {
		return (
			<p role="status" className="text-xs text-muted-foreground">
				Sin datos meteorológicos por ahora.
			</p>
		);
	}

	return (
		<div className="space-y-1.5">
			{lastSuccessfulSyncAt && (
				<p
					data-testid="weather-last-sync"
					className="px-1 text-xs text-muted-foreground"
				>
					Actualizado {formatRelativeTime(lastSuccessfulSyncAt)}
				</p>
			)}

			<div
				role="tablist"
				aria-label="Ciudades"
				className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1"
				onKeyDown={handleTabsKeyDown}
			>
				{orderedCities.map((city) => {
					const isSelected = city.id === effectiveCityId;
					const alertSeverity = getHighestAlertSeverity(city.alerts);
					return (
						<button
							key={city.id}
							ref={(element) => {
								tabRefs.current.set(city.id, element);
							}}
							type="button"
							role="tab"
							id={`${tabsBaseId}-tab-${city.id}`}
							data-testid={`weather-tab-${city.id}`}
							aria-selected={isSelected}
							aria-controls={`${tabsBaseId}-panel-${city.id}`}
							tabIndex={isSelected ? 0 : -1}
							onClick={() => handleSelectCity(city.id)}
							className={cn(
								"inline-flex min-h-11 touch-manipulation items-center justify-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 motion-safe:transition-[color,background-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out",
								isSelected
									? "bg-background text-foreground shadow-sm"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							<span>{WEATHER_CITY_LABELS[city.id]}</span>
							{alertSeverity && (
								<span
									aria-label={`Alerta ${ALERT_SEVERITY_META[alertSeverity].label}`}
									className={cn(
										"size-2 shrink-0 rounded-full",
										ALERT_SEVERITY_META[alertSeverity].dotClass,
									)}
								/>
							)}
						</button>
					);
				})}
			</div>

			<div className="relative grid">
				{orderedCities.map((city) => {
					const isSelected = city.id === effectiveCityId;
					return (
						<div
							key={city.id}
							role="tabpanel"
							id={`${tabsBaseId}-panel-${city.id}`}
							data-testid={`weather-panel-${city.id}`}
							data-state={isSelected ? "active" : "inactive"}
							aria-labelledby={`${tabsBaseId}-tab-${city.id}`}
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
							<CityWeatherBody
								city={city}
								compact={compact}
								isSelected={isSelected}
								forecastPhase={forecastPhase}
								onToggleExtendedForecast={handleToggleExtendedForecast}
								onForecastCollapseEnd={handleForecastCollapseEnd}
							/>
						</div>
					);
				})}
			</div>
		</div>
	);
}

export function WeatherPanel({
	cities,
	isLoading,
	isError,
	errorMessage,
	lastSuccessfulSyncAt,
	activeCity,
	onActiveCityChange,
	expanded: controlledExpanded,
	defaultExpanded = false,
	onExpandedChange,
	stacked = false,
}: WeatherPanelProps) {
	const [uncontrolledExpanded, setUncontrolledExpanded] =
		useState(defaultExpanded);
	const expanded = controlledExpanded ?? uncontrolledExpanded;
	const contentId = useId();

	const clorinda =
		cities.find((city) => city.id === "clorinda") ?? cities[0] ?? null;
	const clorindaCondition = clorinda?.current
		? getWmoCodeMeta(clorinda.current.weatherCode)
		: null;
	const ClorindaIcon = clorindaCondition?.icon ?? null;
	const highestSeverity = getHighestAlertSeverity(
		cities.flatMap((city) => city.alerts),
	);
	const clorindaRainToday = clorinda?.rainfall?.forecastTodayMm ?? 0;

	const handleToggle = () => {
		const next = !expanded;
		if (controlledExpanded === undefined) {
			setUncontrolledExpanded(next);
		}
		onExpandedChange?.(next);
	};

	return (
		<aside
			aria-label="Meteorología"
			className={cn(
				"pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-border bg-background/90 text-foreground shadow-md backdrop-blur-md",
				stacked
					? expanded
						? "min-h-0 w-full flex-1"
						: "w-full shrink-0"
					: "fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] left-[max(0.75rem,env(safe-area-inset-left,0px))] z-20 max-h-[calc(100dvh-8rem)] w-80",
			)}
		>
			<div className="flex shrink-0 items-center justify-between gap-2 p-3">
				<div className="flex min-w-0 flex-1 items-center gap-2">
					<h2 className="min-w-0 truncate text-sm font-semibold text-foreground">
						Meteorología
					</h2>
					{highestSeverity && (
						<span
							data-testid="weather-header-alert-badge"
							aria-label={`Alerta ${ALERT_SEVERITY_META[highestSeverity].label} activa`}
							className={cn(
								"size-2.5 shrink-0 rounded-full ring-2 ring-background",
								ALERT_SEVERITY_META[highestSeverity].dotClass,
							)}
						/>
					)}
					{!expanded && clorinda?.current && ClorindaIcon && (
						<span
							data-testid="weather-header-summary"
							className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground tabular-nums"
						>
							<ClorindaIcon
								className="size-4 shrink-0 text-primary"
								aria-hidden="true"
							/>
							<span className="text-foreground">
								{formatTempC(clorinda.current.temperatureC)}
							</span>
							{clorindaRainToday > 0 && (
								<span className="text-sky-700 dark:text-sky-300">
									· {formatMm(clorindaRainToday)}
								</span>
							)}
						</span>
					)}
				</div>
				<button
					type="button"
					aria-expanded={expanded}
					aria-controls={contentId}
					aria-label={
						expanded
							? "Contraer panel de meteorología"
							: "Expandir panel de meteorología"
					}
					onClick={handleToggle}
					className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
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
					id={contentId}
					className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] [scrollbar-width:thin]"
				>
					<WeatherCitiesContent
						cities={cities}
						isLoading={isLoading}
						isError={isError}
						errorMessage={errorMessage}
						lastSuccessfulSyncAt={lastSuccessfulSyncAt}
						activeCity={activeCity}
						onActiveCityChange={onActiveCityChange}
					/>
				</div>
			)}
		</aside>
	);
}
