import IconContrast from "~icons/material-symbols/contrast";
import IconDarkMode from "~icons/material-symbols/dark-mode-rounded";
import IconLightMode from "~icons/material-symbols/light-mode-rounded";
import { cn } from "@/lib/utils";
import { type ThemeMode, useThemeStore } from "@/stores/theme.store";

const THEME_OPTIONS: ReadonlyArray<{
	mode: ThemeMode;
	label: string;
	Icon: typeof IconLightMode;
}> = [
	{
		mode: "system",
		label: "Sistema",
		Icon: IconContrast,
	},
	{
		mode: "light",
		label: "Claro",
		Icon: IconLightMode,
	},
	{
		mode: "dark",
		label: "Oscuro",
		Icon: IconDarkMode,
	},
];

const SEGMENT_CLASS =
	"flex min-h-11 min-w-11 touch-manipulation flex-1 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

export interface ThemeSettingsPanelProps {
	variant?: "popover" | "drawer";
}

export function ThemeSettingsPanel({
	variant = "popover",
}: ThemeSettingsPanelProps) {
	const theme = useThemeStore((state) => state.theme);
	const setTheme = useThemeStore((state) => state.setTheme);
	const isDrawer = variant === "drawer";

	return (
		<div
			className={cn(
				"space-y-2",
				isDrawer &&
					"rounded-2xl bg-surface-tint p-3.5 text-surface-tint-foreground",
			)}
		>
			<p
				id="theme-settings-label"
				className="text-sm font-semibold text-foreground"
			>
				Tema
			</p>
			<div
				role="radiogroup"
				aria-labelledby="theme-settings-label"
				className={cn(
					"grid grid-cols-3 gap-1 rounded-xl p-1",
					isDrawer ? "bg-background/70" : "bg-muted",
				)}
			>
				{THEME_OPTIONS.map(({ mode, label, Icon }) => {
					const isSelected = theme === mode;
					return (
						<button
							key={mode}
							type="button"
							role="radio"
							aria-checked={isSelected}
							aria-label={label}
							title={label}
							onClick={() => setTheme(mode)}
							className={cn(
								SEGMENT_CLASS,
								isDrawer && "flex-col gap-1 px-2 py-2",
								isSelected
									? "bg-background text-foreground shadow-sm ring-1 ring-border"
									: "text-muted-foreground hover:text-foreground active:bg-background/70",
							)}
						>
							<Icon className="size-5" aria-hidden="true" />
							{isDrawer && (
								<span className="text-xs leading-tight font-medium">
									{label}
								</span>
							)}
						</button>
					);
				})}
			</div>
		</div>
	);
}
