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

export function ThemeSettingsPanel() {
	const theme = useThemeStore((state) => state.theme);
	const setTheme = useThemeStore((state) => state.setTheme);

	return (
		<div className="space-y-2">
			<p
				id="theme-settings-label"
				className="text-sm font-semibold text-foreground"
			>
				Tema
			</p>
			<div
				role="radiogroup"
				aria-labelledby="theme-settings-label"
				className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1"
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
								isSelected
									? "bg-background text-foreground shadow-sm ring-1 ring-border"
									: "text-muted-foreground hover:text-foreground active:bg-background/70",
							)}
						>
							<Icon className="size-5" aria-hidden="true" />
						</button>
					);
				})}
			</div>
		</div>
	);
}
