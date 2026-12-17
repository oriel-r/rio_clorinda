import IconAdd from "~icons/material-symbols/add-rounded";
import IconMonitoring from "~icons/material-symbols/monitoring-rounded";
import IconPhoneInTalk from "~icons/material-symbols/phone-in-talk-rounded";
import { cn } from "@/lib/utils";

export type MobileTab = "levels" | "phones";

export interface MobileBottomBarProps {
	activeTab: MobileTab | null;
	onSelectTab: (tab: MobileTab) => void;
	onAddPoint?: () => void;
	isAddingPoint?: boolean;
}

const TAB_BUTTON_CLASS =
	"flex min-h-12 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

export function MobileBottomBar({
	activeTab,
	onSelectTab,
	onAddPoint,
	isAddingPoint = false,
}: MobileBottomBarProps) {
	const renderTab = (tab: MobileTab, label: string, Icon: typeof IconMonitoring) => {
		const isActive = activeTab === tab;
		return (
			<button
				type="button"
				aria-pressed={isActive}
				onClick={() => onSelectTab(tab)}
				className={cn(
					TAB_BUTTON_CLASS,
					isActive
						? "bg-muted text-primary"
						: "text-muted-foreground hover:bg-muted/70 hover:text-foreground active:bg-muted/80",
				)}
			>
				<Icon className="size-6 shrink-0" aria-hidden="true" />
				<span className="text-xs leading-tight font-medium">{label}</span>
			</button>
		);
	};

	return (
		<nav
			aria-label="Navegación principal"
			data-testid="mobile-bottom-bar"
			className="fixed inset-x-0 bottom-0 z-[60] border-t border-border bg-background/90 shadow-[0_-4px_24px_rgba(0,0,0,0.08)] backdrop-blur-md"
		>
			<div className="grid h-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px))] grid-cols-[1fr_auto_1fr] items-center px-2">
				<div className="flex justify-center">
					{renderTab("levels", "Niveles", IconMonitoring)}
				</div>
				<button
					type="button"
					aria-label="Agregar punto en el mapa"
					aria-pressed={isAddingPoint}
					onClick={() => onAddPoint?.()}
					className="inline-flex size-14 -translate-y-3 touch-manipulation items-center justify-center self-center justify-self-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95"
				>
					<IconAdd
						className={cn("size-7 transition-transform", isAddingPoint && "rotate-45")}
						aria-hidden="true"
					/>
				</button>
				<div className="flex justify-center">
					{renderTab("phones", "Teléfonos útiles", IconPhoneInTalk)}
				</div>
			</div>
		</nav>
	);
}
