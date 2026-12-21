import IconAdd from "~icons/material-symbols/add-rounded";
import IconMonitoring from "~icons/material-symbols/monitoring-rounded";
import IconPartlyCloudy from "~icons/material-symbols/partly-cloudy-day-rounded";
import IconPhoneInTalk from "~icons/material-symbols/phone-in-talk-rounded";
import { ALERT_SEVERITY_META } from "@/features/weather/weather.labels";
import { cn } from "@/lib/utils";
import type { WeatherAlertSeverity } from "../../../shared/api";

export type MobileTab = "levels" | "weather" | "phones";

export interface MobileBottomBarProps {
	activeTab: MobileTab | null;
	onSelectTab: (tab: MobileTab) => void;
	onAddPoint?: () => void;
	isAddingPoint?: boolean;
	hasWeatherAlert?: boolean;
	weatherAlertSeverity?: WeatherAlertSeverity | null;
}

const TAB_BUTTON_CLASS =
	"flex min-h-12 w-full min-w-0 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

export function MobileBottomBar({
	activeTab,
	onSelectTab,
	onAddPoint,
	isAddingPoint = false,
	hasWeatherAlert = false,
	weatherAlertSeverity = null,
}: MobileBottomBarProps) {
	const renderTab = (
		tab: MobileTab,
		label: string,
		Icon: typeof IconMonitoring,
		options?: { ariaLabel?: string; showBadge?: boolean; className?: string },
	) => {
		const isActive = activeTab === tab;
		const badgeDotClass =
			weatherAlertSeverity !== null
				? ALERT_SEVERITY_META[weatherAlertSeverity].dotClass
				: "bg-amber-500";
		return (
			<button
				type="button"
				aria-label={options?.ariaLabel}
				aria-pressed={isActive}
				onClick={() => onSelectTab(tab)}
				className={cn(
					TAB_BUTTON_CLASS,
					options?.className,
					isActive
						? "bg-muted text-primary"
						: "text-muted-foreground hover:bg-muted/70 hover:text-foreground active:bg-muted/80",
				)}
			>
				<span className="relative inline-flex">
					<Icon className="size-6 shrink-0" aria-hidden="true" />
					{options?.showBadge && (
						<span
							data-testid="mobile-weather-alert-badge"
							aria-hidden="true"
							className={cn(
								"absolute -top-0.5 -right-1 size-2.5 rounded-full ring-2 ring-background",
								badgeDotClass,
							)}
						/>
					)}
				</span>
				<span className="truncate text-[11px] leading-tight font-medium">
					{label}
				</span>
			</button>
		);
	};

	return (
		<nav
			aria-label="Navegación principal"
			data-testid="mobile-bottom-bar"
			className="fixed inset-x-0 bottom-0 z-[60] border-t border-border bg-background/90 shadow-[0_-4px_24px_rgba(0,0,0,0.08)] backdrop-blur-md"
		>
			<div className="grid h-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px))] grid-cols-[1fr_auto_1fr] items-center gap-2 px-2">
				<div className="grid min-w-0 grid-cols-2 items-center gap-1">
					{renderTab("levels", "Niveles", IconMonitoring)}
					{renderTab("weather", "Clima", IconPartlyCloudy, {
						ariaLabel: hasWeatherAlert ? "Clima (alerta activa)" : "Clima",
						showBadge: hasWeatherAlert,
					})}
				</div>
				<button
					type="button"
					aria-label="Agregar punto en el mapa"
					aria-pressed={isAddingPoint}
					onClick={() => onAddPoint?.()}
					className="inline-flex size-14 -translate-y-3 touch-manipulation items-center justify-center self-center justify-self-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95"
				>
					<IconAdd
						className={cn(
							"size-7 transition-transform",
							isAddingPoint && "rotate-45",
						)}
						aria-hidden="true"
					/>
				</button>
				<div className="flex min-w-0 justify-center">
					{renderTab("phones", "Teléfonos útiles", IconPhoneInTalk, {
						ariaLabel: "Teléfonos útiles",
						className: "w-auto max-w-full px-3",
					})}
				</div>
			</div>
		</nav>
	);
}
