import IconFormatSize from "~icons/material-symbols/format-size-rounded";
import IconCheck from "~icons/material-symbols/check-rounded";
import IconTextDecrease from "~icons/material-symbols/text-decrease-rounded";
import IconTextIncrease from "~icons/material-symbols/text-increase-rounded";
import { cn } from "@/lib/utils";
import {
	type FontSizePreference,
	useFontSizeStore,
} from "@/stores/font-size.store";

const FONT_SIZE_OPTIONS: ReadonlyArray<{
	preference: FontSizePreference;
	label: string;
	description: string;
	previewFontSize: string;
	Icon: typeof IconFormatSize;
}> = [
	{
		preference: "small",
		label: "Pequeño",
		description: "Texto compacto, el tamaño actual",
		previewFontSize: "12px",
		Icon: IconTextDecrease,
	},
	{
		preference: "normal",
		label: "Normal",
		description: "Equilibrado y recomendado",
		previewFontSize: "16px",
		Icon: IconFormatSize,
	},
	{
		preference: "large",
		label: "Grande",
		description: "Más legible para leer",
		previewFontSize: "20px",
		Icon: IconTextIncrease,
	},
];

export function FontSizeSettingsPanel() {
	const fontSize = useFontSizeStore((state) => state.fontSize);
	const setFontSize = useFontSizeStore((state) => state.setFontSize);

	return (
		<div
			role="radiogroup"
			aria-label="Tamaño del texto"
			className="space-y-2"
		>
			{FONT_SIZE_OPTIONS.map(
				({ preference, label, description, previewFontSize, Icon }) => {
					const isSelected = fontSize === preference;
					return (
						<button
							key={preference}
							type="button"
							role="radio"
							aria-checked={isSelected}
							onClick={() => setFontSize(preference)}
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
							<span
								aria-hidden="true"
								style={{ fontSize: previewFontSize }}
								className="shrink-0 leading-none font-semibold text-muted-foreground tabular-nums"
							>
								Aa
							</span>
							{isSelected && (
								<IconCheck
									className="size-5 shrink-0 text-primary"
									aria-hidden="true"
								/>
							)}
						</button>
					);
				},
			)}
		</div>
	);
}
