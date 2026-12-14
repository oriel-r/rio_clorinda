import IconCheck from "~icons/material-symbols/check-rounded";
import IconContrast from "~icons/material-symbols/contrast";
import IconDarkMode from "~icons/material-symbols/dark-mode-rounded";
import IconLightMode from "~icons/material-symbols/light-mode-rounded";
import { cn } from "@/lib/utils";
import { type ThemeMode, useThemeStore } from "@/stores/theme.store";

const THEME_OPTIONS: ReadonlyArray<{
	mode: ThemeMode;
	label: string;
	description: string;
	Icon: typeof IconLightMode;
}> = [
	{
		mode: "system",
		label: "Sistema",
		description: "Según la configuración del dispositivo",
		Icon: IconContrast,
	},
	{
		mode: "light",
		label: "Claro",
		description: "Modo claro siempre",
		Icon: IconLightMode,
	},
	{
		mode: "dark",
		label: "Oscuro",
		description: "Modo oscuro siempre",
		Icon: IconDarkMode,
	},
];

export function ThemeSettingsPanel() {
	const theme = useThemeStore((state) => state.theme);
	const setTheme = useThemeStore((state) => state.setTheme);

	return (
		<div
			role="radiogroup"
			aria-label="Modo de apariencia"
			className="space-y-2"
		>
			{THEME_OPTIONS.map(({ mode, label, description, Icon }) => {
				const isSelected = theme === mode;
				return (
					<button
						key={mode}
						type="button"
						role="radio"
						aria-checked={isSelected}
						onClick={() => setTheme(mode)}
						className={cn(
							"flex min-h-11 w-full touch-manipulation items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
							isSelected
								? "border-primary bg-muted text-foreground"
								: "border-border bg-card/80 text-foreground hover:bg-muted/70 active:bg-muted/80",
						)}
					>
						<span className="shrink-0 text-muted-foreground">
							<Icon className="size-6" aria-hidden="true" />
						</span>
						<span className="min-w-0 flex-1">
							<span className="block text-sm font-semibold">{label}</span>
							<span className="block text-xs text-muted-foreground">
								{description}
							</span>
						</span>
						{isSelected && (
							<IconCheck
								className="size-5 shrink-0 text-primary"
								aria-hidden="true"
							/>
						)}
					</button>
				);
			})}
		</div>
	);
}
