import IconSettings from "~icons/material-symbols/settings-rounded";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@/components/ui/popover";
import { FontSizeSettingsPanel } from "@/components/layout/FontSizeSettingsPanel";
import { ThemeSettingsPanel } from "@/components/layout/ThemeSettingsPanel";
import { NotificationsSettingsPanel } from "@/features/notifications";
import { PWAInstallSettingsPanel } from "@/features/pwa";

export interface SettingsContentProps {
	variant?: "popover" | "drawer";
}

export function SettingsContent({
	variant = "popover",
}: SettingsContentProps) {
	const isDrawer = variant === "drawer";

	return (
		<div className={isDrawer ? "flex flex-col gap-3" : "flex flex-col gap-4 p-4"}>
			{!isDrawer && (
				<PopoverTitle className="text-sm font-semibold text-foreground">
					Ajustes
				</PopoverTitle>
			)}
			<ThemeSettingsPanel variant={variant} />
			<FontSizeSettingsPanel variant={variant} />
			<NotificationsSettingsPanel />
			<PWAInstallSettingsPanel />
		</div>
	);
}

export function SettingsPopover() {
	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button
						type="button"
						variant="ghost"
						size="icon"
						className="size-11 touch-manipulation rounded-2xl border border-border bg-background/85 text-foreground shadow-md backdrop-blur-md hover:bg-muted/90 active:scale-95"
						aria-label="Ajustes"
					>
						<IconSettings className="size-5" aria-hidden="true" />
					</Button>
				}
			/>
			<PopoverContent side="bottom" align="end" sideOffset={8}>
				<SettingsContent variant="popover" />
			</PopoverContent>
		</Popover>
	);
}
