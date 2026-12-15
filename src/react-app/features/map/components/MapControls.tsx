import IconAdd from "~icons/material-symbols/add-rounded";
import IconContrast from "~icons/material-symbols/contrast";
import IconDarkMode from "~icons/material-symbols/dark-mode-rounded";
import IconLightMode from "~icons/material-symbols/light-mode-rounded";
import IconMyLocation from "~icons/material-symbols/my-location-rounded";
import IconNavigation from "~icons/material-symbols/navigation-rounded";
import IconRemove from "~icons/material-symbols/remove-rounded";
import { Button } from "@/components/ui/button";
import { MapLayersPanel } from "@/features/map/components/MapLayersPanel";
import { CLORINDA_MAX_ZOOM, CLORINDA_MIN_ZOOM } from "@/features/map/map.config";
import { cn } from "@/lib/utils";
import { useIsCompactViewport } from "@/lib/use-media-query";
import { type ThemeMode, useThemeStore } from "@/stores/theme.store";

const THEME_LABELS: Record<ThemeMode, string> = {
	system: "Sistema",
	light: "Claro",
	dark: "Oscuro",
};

function ThemeIcon({ theme }: { theme: ThemeMode }) {
	if (theme === "dark") {
		return <IconDarkMode className="size-5" aria-hidden="true" />;
	}
	if (theme === "light") {
		return <IconLightMode className="size-5" aria-hidden="true" />;
	}
	return <IconContrast className="size-5" aria-hidden="true" />;
}

export interface MapControlsProps {
	hasMap: boolean;
	zoom: number;
	bearing: number;
	onZoomIn: () => void;
	onZoomOut: () => void;
	onResetNorth: () => void;
	onRecenter: () => void;
}

const CONTROL_BUTTON_CLASS =
	"size-11 rounded-xl text-foreground hover:bg-muted/80 active:scale-95";

export function MapControls({
	hasMap,
	zoom,
	bearing,
	onZoomIn,
	onZoomOut,
	onResetNorth,
	onRecenter,
}: MapControlsProps) {
	const theme = useThemeStore((state) => state.theme);
	const cycleTheme = useThemeStore((state) => state.cycleTheme);
	const isCompact = useIsCompactViewport();

	const canZoomIn = hasMap && zoom < CLORINDA_MAX_ZOOM - 0.01;
	const canZoomOut = hasMap && zoom > CLORINDA_MIN_ZOOM + 0.01;

	return (
		<>
			<div className="pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))] z-10 flex items-center gap-2">
				<div className="pointer-events-auto">
					<MapLayersPanel />
				</div>
				{!isCompact && (
					<Button
						type="button"
						variant="ghost"
						size="icon"
						onClick={cycleTheme}
						aria-label={`Cambiar tema (actual: ${THEME_LABELS[theme]})`}
						className="pointer-events-auto size-11 rounded-2xl border border-border bg-background/85 text-foreground shadow-md backdrop-blur-md hover:bg-muted/90"
					>
						<ThemeIcon theme={theme} />
					</Button>
				)}
			</div>

			{hasMap && (
				<div
					role="toolbar"
					aria-label="Controles del mapa"
					className={cn(
						"pointer-events-auto fixed right-[max(0.75rem,env(safe-area-inset-right,0px))] z-10 flex flex-col gap-1 rounded-2xl border border-border bg-background/85 p-1 shadow-md backdrop-blur-md",
						isCompact
							? "bottom-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px)+0.75rem)]"
							: "bottom-[max(1rem,env(safe-area-inset-bottom,0px))]",
					)}
				>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						onClick={onZoomIn}
						disabled={!canZoomIn}
						aria-label="Acercar mapa"
						className={CONTROL_BUTTON_CLASS}
					>
						<IconAdd className="size-5" aria-hidden="true" />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						onClick={onZoomOut}
						disabled={!canZoomOut}
						aria-label="Alejar mapa"
						className={CONTROL_BUTTON_CLASS}
					>
						<IconRemove className="size-5" aria-hidden="true" />
					</Button>
					<div className="mx-2 h-px bg-border" aria-hidden="true" />
					<Button
						type="button"
						variant="ghost"
						size="icon"
						onClick={onResetNorth}
						aria-label="Orientar al norte"
						className={CONTROL_BUTTON_CLASS}
					>
						<IconNavigation
							className="size-5 transition-transform duration-150"
							style={{ transform: `rotate(${-bearing}deg)` }}
							aria-hidden="true"
						/>
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						onClick={onRecenter}
						aria-label="Centrar en Clorinda"
						className={CONTROL_BUTTON_CLASS}
					>
						<IconMyLocation className="size-5" aria-hidden="true" />
					</Button>
				</div>
			)}
		</>
	);
}
