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

export function FontSizeSettingsPanel() {
	const fontSize = useFontSizeStore((state) => state.fontSize);
	const setFontSize = useFontSizeStore((state) => state.setFontSize);

	return (
		<div className="space-y-2">
			<p
				id="font-size-settings-label"
				className="text-sm font-semibold text-foreground"
			>
				Tamaño de letra
			</p>
			<div
				role="radiogroup"
				aria-labelledby="font-size-settings-label"
				className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1"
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
						</button>
					);
				})}
			</div>
		</div>
	);
}
