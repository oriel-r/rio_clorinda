import { cn } from "@/lib/utils";
import {
	type FontSizePreference,
	useFontSizeStore,
} from "@/stores/font-size.store";

const FONT_SIZE_OPTIONS: ReadonlyArray<{
	preference: FontSizePreference;
	label: string;
	previewFontSize: string;
}> = [
	{
		preference: "small",
		label: "Pequeño",
		previewFontSize: "12px",
	},
	{
		preference: "normal",
		label: "Normal",
		previewFontSize: "16px",
	},
	{
		preference: "large",
		label: "Grande",
		previewFontSize: "24px",
	},
];

const SEGMENT_CLASS =
	"flex min-h-11 min-w-11 touch-manipulation flex-1 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

export interface FontSizeSettingsPanelProps {
	variant?: "popover" | "drawer";
}

export function FontSizeSettingsPanel({
	variant = "popover",
}: FontSizeSettingsPanelProps) {
	const fontSize = useFontSizeStore((state) => state.fontSize);
	const setFontSize = useFontSizeStore((state) => state.setFontSize);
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
				id="font-size-settings-label"
				className="text-sm font-semibold text-foreground"
			>
				Tamaño de letra
			</p>
			<div
				role="radiogroup"
				aria-labelledby="font-size-settings-label"
				className={cn(
					"grid grid-cols-3 gap-1 rounded-xl p-1",
					isDrawer ? "bg-background/70" : "bg-muted",
				)}
			>
				{FONT_SIZE_OPTIONS.map(({ preference, label, previewFontSize }) => {
					const isSelected = fontSize === preference;
					return (
						<button
							key={preference}
							type="button"
							role="radio"
							aria-checked={isSelected}
							aria-label={label}
							title={label}
							onClick={() => setFontSize(preference)}
							className={cn(
								SEGMENT_CLASS,
								isDrawer && "flex-col gap-1 px-2 py-2",
								isSelected
									? "bg-background text-foreground shadow-sm ring-1 ring-border"
									: "text-muted-foreground hover:text-foreground active:bg-background/70",
							)}
						>
							<span
								aria-hidden="true"
								style={{ fontSize: previewFontSize }}
								className="leading-none font-semibold tabular-nums"
							>
								A
							</span>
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
