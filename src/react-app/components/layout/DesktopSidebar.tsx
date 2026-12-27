import {
	type ReactNode,
	type RefObject,
	type TransitionEvent,
	useEffect,
	useId,
	useState,
} from "react";
import IconAdd from "~icons/material-symbols/add-rounded";
import IconChevronLeft from "~icons/material-symbols/chevron-left-rounded";
import IconClose from "~icons/material-symbols/close-rounded";
import IconInfo from "~icons/material-symbols/info-rounded";
import IconMonitoring from "~icons/material-symbols/monitoring-rounded";
import IconPartlyCloudy from "~icons/material-symbols/partly-cloudy-day-rounded";
import IconPhoneInTalk from "~icons/material-symbols/phone-in-talk-rounded";
import IconSettings from "~icons/material-symbols/settings-rounded";
import { Button } from "@/components/ui/button";
import { ALERT_SEVERITY_META } from "@/features/weather/weather.labels";
import { cn } from "@/lib/utils";
import type { DesktopSidebarSection } from "@/stores/desktop-sidebar.store";
import type { WeatherAlertSeverity } from "../../../shared/api";

export interface DesktopSidebarProps {
	activeSection: DesktopSidebarSection | null;
	onSelectSection: (section: DesktopSidebarSection | null) => void;
	onToggleSection: (section: DesktopSidebarSection) => void;
	onAddPoint: () => void;
	isAddingPoint: boolean;
	hasWeatherAlert?: boolean;
	weatherAlertSeverity?: WeatherAlertSeverity | null;
	hasSelectedFeature?: boolean;
	sidebarRef?: RefObject<HTMLDivElement | null>;
	renderLevels: () => ReactNode;
	renderWeather: () => ReactNode;
	renderPhones: () => ReactNode;
	renderInfo: () => ReactNode;
	renderSettings: () => ReactNode;
}

type DrawerPhase = "entering" | "open" | "exiting-slide" | "exiting-handoff";

const SECTION_META: Record<
	DesktopSidebarSection,
	{ title: string; closeLabel: string; description?: ReactNode }
> = {
	levels: {
		title: "Niveles del río",
		closeLabel: "niveles",
	},
	weather: {
		title: "Meteorología",
		closeLabel: "meteorología",
	},
	phones: {
		title: "Teléfonos útiles",
		closeLabel: "teléfonos útiles",
		description: (
			<>
				Tocá{" "}
				<span className="inline-flex items-center align-[-0.2em]">
					<IconPhoneInTalk className="size-4" aria-hidden="true" />
					<span className="sr-only">el teléfono</span>
				</span>{" "}
				para llamar al número principal. Si no atienden, tocá el + para ver los
				demás números.
			</>
		),
	},
	info: {
		title: "Información",
		closeLabel: "información",
	},
	settings: {
		title: "Ajustes",
		closeLabel: "ajustes",
	},
};

const RAIL_BUTTON_CLASS =
	"relative flex min-h-14 w-full min-w-0 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] leading-tight font-medium transition-[background-color,color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

function canRunMotion(): boolean {
	if (typeof window === "undefined") {
		return false;
	}
	if (
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		return false;
	}
	return typeof Element !== "undefined" && typeof Element.prototype.getAnimations === "function";
}

export function DesktopSidebar({
	activeSection,
	onSelectSection,
	onToggleSection,
	onAddPoint,
	isAddingPoint,
	hasWeatherAlert = false,
	weatherAlertSeverity = null,
	hasSelectedFeature = false,
	sidebarRef,
	renderLevels,
	renderWeather,
	renderPhones,
	renderInfo,
	renderSettings,
}: DesktopSidebarProps) {
	const drawerId = useId();
	const isSectionDrawerOpen = activeSection !== null && !isAddingPoint;
	const isDrawerExpanded = isAddingPoint || activeSection !== null;

	const [renderedSection, setRenderedSection] =
		useState<DesktopSidebarSection | null>(
			isSectionDrawerOpen ? activeSection : null,
		);
	const [drawerPhase, setDrawerPhase] = useState<DrawerPhase>("open");
	const [prevIsSectionDrawerOpen, setPrevIsSectionDrawerOpen] =
		useState(isSectionDrawerOpen);
	const [prevActiveSection, setPrevActiveSection] = useState(activeSection);
	const [prevIsAddingPoint, setPrevIsAddingPoint] = useState(isAddingPoint);

	if (
		prevIsSectionDrawerOpen !== isSectionDrawerOpen ||
		prevActiveSection !== activeSection ||
		prevIsAddingPoint !== isAddingPoint
	) {
		const wasOpen = prevIsSectionDrawerOpen;
		const wasAdding = prevIsAddingPoint;
		setPrevIsSectionDrawerOpen(isSectionDrawerOpen);
		setPrevActiveSection(activeSection);
		setPrevIsAddingPoint(isAddingPoint);

		if (isSectionDrawerOpen && activeSection !== null) {
			setRenderedSection(activeSection);
			if (!wasOpen && !wasAdding && renderedSection === null && canRunMotion()) {
				setDrawerPhase("entering");
			} else {
				setDrawerPhase("open");
			}
		} else if (wasOpen && renderedSection !== null) {
			if (canRunMotion()) {
				setDrawerPhase(isAddingPoint ? "exiting-handoff" : "exiting-slide");
			} else {
				setRenderedSection(null);
				setDrawerPhase("open");
			}
		}
	}

	useEffect(() => {
		if (drawerPhase !== "entering") {
			return;
		}
		let innerRaf = 0;
		const outerRaf = requestAnimationFrame(() => {
			innerRaf = requestAnimationFrame(() => {
				setDrawerPhase("open");
			});
		});
		return () => {
			cancelAnimationFrame(outerRaf);
			cancelAnimationFrame(innerRaf);
		};
	}, [drawerPhase]);

	useEffect(() => {
		if (drawerPhase !== "exiting-slide" && drawerPhase !== "exiting-handoff") {
			return;
		}
		const delay = drawerPhase === "exiting-handoff" ? 240 : 320;
		const timer = window.setTimeout(() => {
			setRenderedSection(null);
			setDrawerPhase("open");
		}, delay);
		return () => window.clearTimeout(timer);
	}, [drawerPhase]);

	useEffect(() => {
		const root = document.documentElement;
		root.dataset.desktopSidebar = "mounted";
		root.style.setProperty(
			"--desktop-drawer-progress",
			isDrawerExpanded ? "1" : "0",
		);
		return () => {
			delete root.dataset.desktopSidebar;
			root.style.setProperty("--desktop-drawer-progress", "0");
		};
	}, [isDrawerExpanded]);

	useEffect(() => {
		if (!isSectionDrawerOpen || hasSelectedFeature) {
			return;
		}
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") {
				return;
			}
			if (
				document.querySelector(
					'[role="dialog"], [data-slot="popover-content"]',
				)
			) {
				return;
			}
			onSelectSection(null);
		};
		document.addEventListener("keydown", handleKeyDown);
		return () => document.removeEventListener("keydown", handleKeyDown);
	}, [hasSelectedFeature, isSectionDrawerOpen, onSelectSection]);

	const handleAsideTransitionEnd = (event: TransitionEvent<HTMLElement>) => {
		if (event.target !== event.currentTarget) {
			return;
		}
		if (drawerPhase === "exiting-slide" && event.propertyName === "transform") {
			setRenderedSection(null);
			setDrawerPhase("open");
		} else if (
			drawerPhase === "exiting-handoff" &&
			event.propertyName === "opacity"
		) {
			setRenderedSection(null);
			setDrawerPhase("open");
		}
	};

	const badgeDotClass =
		weatherAlertSeverity !== null
			? ALERT_SEVERITY_META[weatherAlertSeverity].dotClass
			: "bg-amber-500";

	const renderRailButton = (
		section: DesktopSidebarSection,
		label: string,
		Icon: typeof IconMonitoring,
		options?: { ariaLabel?: string; showBadge?: boolean },
	) => {
		const isActive = !isAddingPoint && activeSection === section;
		return (
			<button
				type="button"
				aria-label={options?.ariaLabel}
				aria-expanded={isActive}
				aria-controls={drawerId}
				onClick={() => onToggleSection(section)}
				className={cn(
					RAIL_BUTTON_CLASS,
					isActive
						? "bg-muted text-primary shadow-xs"
						: "text-muted-foreground hover:bg-muted/70 hover:text-foreground active:bg-muted/80",
				)}
			>
				<span
					aria-hidden="true"
					className={cn(
						"absolute top-1/2 -left-1.5 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
						isActive ? "scale-y-100 opacity-100" : "scale-y-50 opacity-0",
					)}
				/>
				<span className="relative inline-flex">
					<Icon className="size-6 shrink-0" aria-hidden="true" />
					{options?.showBadge && (
						<span
							data-testid="desktop-weather-alert-badge"
							aria-hidden="true"
							className={cn(
								"absolute -top-0.5 -right-1 size-2.5 rounded-full ring-2 ring-background",
								badgeDotClass,
							)}
						/>
					)}
				</span>
				<span className="w-full truncate text-center">{label}</span>
			</button>
		);
	};

	const renderSectionContent = (section: DesktopSidebarSection) => {
		switch (section) {
			case "levels":
				return renderLevels();
			case "weather":
				return renderWeather();
			case "phones":
				return renderPhones();
			case "info":
				return renderInfo();
			case "settings":
				return renderSettings();
		}
	};

	const displaySection = renderedSection;
	const sectionMeta = displaySection ? SECTION_META[displaySection] : null;
	const isExiting =
		drawerPhase === "exiting-slide" || drawerPhase === "exiting-handoff";

	return (
		<div
			ref={sidebarRef}
			data-testid="desktop-sidebar-container"
			className={cn(
				"pointer-events-none fixed inset-y-0 left-0 z-40 flex",
				isDrawerExpanded
					? "w-[calc(var(--desktop-rail-width)+var(--desktop-drawer-width))]"
					: "w-(--desktop-rail-width)",
			)}
		>
			<nav
				aria-label="Navegación principal"
				data-testid="desktop-sidebar-rail"
				className="pointer-events-auto relative z-40 flex h-full w-(--desktop-rail-width) shrink-0 flex-col items-center overflow-x-hidden overflow-y-auto border-r border-border bg-background/95 py-3 shadow-sm backdrop-blur-md [scrollbar-width:none]"
			>
				<div className="flex w-full flex-col items-center px-1.5">
					<button
						type="button"
						data-testid="desktop-add-marker-button"
						aria-label="Agregar punto en el mapa"
						aria-pressed={isAddingPoint}
						onClick={onAddPoint}
						className="group flex w-full touch-manipulation flex-col items-center gap-1 rounded-xl py-1 text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
					>
						<span
							className={cn(
								"inline-flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md transition-[background-color,box-shadow,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:bg-primary/90 group-hover:shadow-lg group-active:scale-95",
								isAddingPoint &&
									"ring-2 ring-ring ring-offset-2 ring-offset-background",
							)}
						>
							<IconAdd
								className={cn(
									"size-6 motion-safe:transition-transform motion-safe:duration-[300ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]",
									isAddingPoint && "rotate-45",
								)}
								aria-hidden="true"
							/>
						</span>
						<span className="text-[11px] leading-tight font-semibold">
							Agregar
						</span>
					</button>
				</div>

				<div className="my-2.5 h-px w-8 bg-border/80" aria-hidden="true" />

				<div className="flex w-full flex-col gap-1 px-1.5">
					{renderRailButton("levels", "Niveles", IconMonitoring)}
					{renderRailButton("weather", "Clima", IconPartlyCloudy, {
						ariaLabel: hasWeatherAlert ? "Clima (alerta activa)" : "Clima",
						showBadge: hasWeatherAlert,
					})}
					{renderRailButton("phones", "Teléfonos", IconPhoneInTalk, {
						ariaLabel: "Teléfonos útiles",
					})}
				</div>

				<div className="mt-auto flex w-full flex-col items-center gap-1 px-1.5 pt-2">
					<div className="mb-1 h-px w-8 bg-border/80" aria-hidden="true" />
					{renderRailButton("info", "Info", IconInfo, {
						ariaLabel: "Información del mapa y contacto",
					})}
					{renderRailButton("settings", "Ajustes", IconSettings, {
						ariaLabel: "Ajustes",
					})}
				</div>
			</nav>

			{displaySection && sectionMeta && (
				<aside
					id={drawerId}
					aria-label={sectionMeta.title}
					aria-hidden={isExiting || undefined}
					inert={isExiting || undefined}
					data-testid="desktop-sidebar-drawer"
					data-section={displaySection}
					data-state={drawerPhase}
					onTransitionEnd={handleAsideTransitionEnd}
					className={cn(
						"fixed inset-y-0 left-(--desktop-rail-width) z-30 flex h-full w-(--desktop-drawer-width) shrink-0 flex-col border-r border-border bg-background/95 text-foreground shadow-[4px_0_24px_rgba(0,0,0,0.08)] backdrop-blur-md will-change-[transform,opacity] motion-safe:transition-[transform,opacity] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]",
						drawerPhase === "entering" &&
							"pointer-events-none -translate-x-full opacity-100 motion-safe:duration-[340ms]",
						drawerPhase === "open" &&
							"pointer-events-auto translate-x-0 opacity-100 motion-safe:duration-[340ms]",
						drawerPhase === "exiting-slide" &&
							"pointer-events-none -translate-x-full opacity-100 motion-safe:duration-[280ms]",
						drawerPhase === "exiting-handoff" &&
							"pointer-events-none translate-x-0 opacity-0 motion-safe:duration-200",
					)}
				>
					<div
						key={displaySection}
						className="flex min-h-0 flex-1 flex-col motion-safe:animate-[drawer-content-in_220ms_var(--ease-drawer)_both]"
					>
						<div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/60 px-4 pt-3.5 pb-3">
							<div className="min-w-0 flex-1 space-y-1">
								<h2 className="flex items-center gap-2 text-base font-semibold text-balance text-foreground">
									{displaySection === "phones" && (
										<IconPhoneInTalk
											className="size-5 shrink-0"
											aria-hidden="true"
										/>
									)}
									{sectionMeta.title}
								</h2>
								{sectionMeta.description && (
									<p className="text-xs leading-snug text-muted-foreground">
										{sectionMeta.description}
									</p>
								)}
							</div>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label={`Cerrar ${sectionMeta.closeLabel}`}
								onClick={() => onSelectSection(null)}
								className="size-10 shrink-0 touch-manipulation rounded-xl"
							>
								<IconClose className="size-5" aria-hidden="true" />
							</Button>
						</div>

						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 [scrollbar-width:thin]">
							{renderSectionContent(displaySection)}
						</div>
					</div>

					<button
						type="button"
						data-testid="desktop-sidebar-collapse-handle"
						aria-label="Contraer panel lateral"
						onClick={() => onSelectSection(null)}
						className="pointer-events-auto absolute top-1/2 -right-6 flex h-12 w-6 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-border bg-background/95 text-muted-foreground shadow-md backdrop-blur-md transition-colors duration-200 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
					>
						<IconChevronLeft className="size-5" aria-hidden="true" />
					</button>
				</aside>
			)}
		</div>
	);
}
