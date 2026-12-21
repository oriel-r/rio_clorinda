import { type KeyboardEvent, useId, useRef, useState } from "react";
import IconAir from "~icons/material-symbols/air-rounded";
import IconChevronRight from "~icons/material-symbols/chevron-right-rounded";
import IconExpandLess from "~icons/material-symbols/expand-less-rounded";
import IconExpandMore from "~icons/material-symbols/expand-more-rounded";
import IconOpenInNew from "~icons/material-symbols/open-in-new-rounded";
import IconWarning from "~icons/material-symbols/warning-rounded";
import IconWaterDrop from "~icons/material-symbols/water-drop-rounded";
import { formatRelativeTime } from "@/features/hydrometry/hydrometry.format";
import {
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
	getHighestAlertSeverity,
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
}

export interface WeatherPanelProps extends WeatherCitiesContentProps {
	expanded?: boolean;
	defaultExpanded?: boolean;
	onExpandedChange?: (expanded: boolean) => void;
	stacked?: boolean;
}

function WeatherAlertBanner({ alert }: { alert: WeatherAlert }) {
	const meta = ALERT_SEVERITY_META[alert.severity];
	const agencyLabel = ALERT_AGENCY_LABELS[alert.agency];
	const windowText = formatAlertWindow(alert.startsAt, alert.expiresAt);

	return (
		<details
			data-testid={`weather-alert-${alert.id}`}
			className={cn(
				"group overflow-hidden rounded-2xl border text-sm",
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
				<span className="min-w-0 flex-1 leading-tight">{alert.title}</span>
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

function CityWeatherBody({ city }: { city: WeatherCitySnapshot }) {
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

	if (!current && !rainfall && city.dailyForecast.length === 0) {
		return (
			<p role="status" className="text-xs text-muted-foreground">
				Sin datos meteorológicos para {city.name} por ahora.
			</p>
		);
	}

	return (
		<div className="space-y-2">
			{city.alerts.length > 0 && (
				<div className="space-y-1.5">
					{city.alerts.map((alert) => (
						<WeatherAlertBanner key={alert.id} alert={alert} />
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
						<p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
							<span className="inline-flex items-center gap-1">
								<IconAir className="size-3.5 shrink-0" aria-hidden="true" />
								Viento {formatWindKmh(current.windSpeedKmh)}
							</span>
							<span>·</span>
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

			{city.dailyForecast.length > 0 && (
				<section
					aria-label={`Pronóstico de 5 días para ${city.name}`}
					className="rounded-2xl bg-surface-tint px-3 py-2 text-surface-tint-foreground"
				>
					<ul className="divide-y divide-border/50">
						{city.dailyForecast.map((day, index) => {
							const meta = getWmoCodeMeta(day.weatherCode);
							const DayIcon = meta.icon;
							const prob = formatProbabilityPct(
								day.precipitationProbabilityPct,
							);
							const hasRain = day.precipitationMm > 0;
							return (
								<li
									key={day.date}
									className="grid grid-cols-[4.5rem_1.5rem_1fr_auto] items-center gap-2 py-1.5 text-xs"
								>
									<span className="font-medium text-foreground">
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
										{hasRain
											? `${formatMm(day.precipitationMm)}${prob ? ` · ${prob}` : ""}`
											: prob
												? prob
												: "—"}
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
			)}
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
}: WeatherCitiesContentProps) {
	const [uncontrolledCity, setUncontrolledCity] =
		useState<WeatherCityId>("clorinda");
	const [transitionDirection, setTransitionDirection] = useState(1);
	const activeCity = controlledCity ?? uncontrolledCity;
	const tabsBaseId = useId().replace(/:/g, "");
	const tabRefs = useRef(new Map<WeatherCityId, HTMLButtonElement | null>());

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
							<CityWeatherBody city={city} />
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
