import IconInstagram from "~icons/simple-icons/instagram";
import IconWhatsApp from "~icons/simple-icons/whatsapp";
import IconInfo from "~icons/material-symbols/info-rounded";
import IconLanguage from "~icons/material-symbols/language-rounded";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useIsCompactViewport } from "@/lib/use-media-query";

const CONTACT_LINKS = [
	{
		id: "instagram",
		label: "Instagram de Oriel",
		href: "https://instagram.com/oriel.r",
		icon: IconInstagram,
	},
	{
		id: "website",
		label: "Sitio web de Oriel",
		href: "https://oriel.is-a.dev",
		icon: IconLanguage,
	},
	{
		id: "whatsapp",
		label: "WhatsApp de Oriel",
		href: "https://wa.me/543718446327",
		icon: IconWhatsApp,
	},
] as const;

export interface MapInfoContentProps {
	variant?: "popover" | "drawer";
}

export function MapInfoContent({ variant = "popover" }: MapInfoContentProps) {
	const isDrawer = variant === "drawer";

	return (
		<div className={cn("flex flex-col", isDrawer ? "gap-4" : "gap-3 p-3.5")}>
			{!isDrawer && (
				<PopoverTitle className="text-sm font-semibold text-foreground">
					Información
				</PopoverTitle>
			)}

			<div
				className={cn(
					"text-xs leading-relaxed text-muted-foreground",
					isDrawer && "rounded-2xl bg-surface-tint px-3.5 py-3",
				)}
			>
				{isDrawer && (
					<p className="mb-1.5 text-sm font-semibold text-foreground">
						Fuentes y atribución
					</p>
				)}
				<p>
					Mapa:{" "}
					<a
						href="https://protomaps.com"
						target="_blank"
						rel="noreferrer noopener"
						className="font-medium text-foreground underline-offset-2 hover:underline"
					>
						Protomaps
					</a>{" "}
					· ©{" "}
					<a
						href="https://openstreetmap.org/copyright"
						target="_blank"
						rel="noreferrer noopener"
						className="font-medium text-foreground underline-offset-2 hover:underline"
					>
						OpenStreetMap
					</a>
					<br />
					Satélite:{" "}
					<a
						href="https://dataspace.copernicus.eu"
						target="_blank"
						rel="noreferrer noopener"
						className="font-medium text-foreground underline-offset-2 hover:underline"
					>
						Copernicus Sentinel data
					</a>
				</p>
			</div>

			<div
				className={cn(
					"rounded-xl bg-surface-tint text-xs leading-snug text-muted-foreground",
					isDrawer ? "rounded-2xl px-3.5 py-3" : "px-3 py-2",
				)}
			>
				<p className={cn("font-medium text-foreground", isDrawer && "text-sm font-semibold")}>
					Datos comunitarios y no oficiales
				</p>
				<p className={cn(isDrawer ? "mt-1" : "mt-0.5")}>
					No es una fuente oficial; usala como referencia complementaria.
				</p>
			</div>

			<div
				className={cn(
					"flex flex-wrap items-center justify-between gap-2",
					isDrawer && "rounded-2xl bg-surface-tint px-3.5 py-2.5",
				)}
			>
				<p className={cn("text-muted-foreground", isDrawer ? "text-sm font-medium text-foreground" : "text-xs")}>
					Hecho por Oriel
				</p>
				<div className="flex items-center gap-1">
					{CONTACT_LINKS.map((contact) => {
						const Icon = contact.icon;
						return (
							<a
								key={contact.id}
								href={contact.href}
								target="_blank"
								rel="noreferrer noopener"
								aria-label={contact.label}
								title={contact.label}
								className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-muted/80"
							>
								<Icon className="size-5" aria-hidden="true" />
							</a>
						);
					})}
				</div>
			</div>
		</div>
	);
}

export function MapInfoPopover() {
	const isCompact = useIsCompactViewport();

	return (
		<div
			className={cn(
				"fixed z-10",
				isCompact
					? "top-[max(0.75rem,env(safe-area-inset-top,0px))] left-[max(0.75rem,env(safe-area-inset-left,0px))]"
					: "bottom-[max(1rem,env(safe-area-inset-bottom,0px))] left-[max(0.75rem,env(safe-area-inset-left,0px))]",
			)}
		>
			<Popover>
				<PopoverTrigger
					render={
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="size-11 touch-manipulation rounded-2xl border border-border bg-background/85 text-foreground shadow-md backdrop-blur-md hover:bg-muted/90 active:scale-95"
							aria-label="Información del mapa y contacto"
						>
							<IconInfo className="size-5" aria-hidden="true" />
						</Button>
					}
				/>
				<PopoverContent
					side={isCompact ? "bottom" : "top"}
					align="start"
					sideOffset={8}
					className="w-auto max-w-[min(18rem,calc(100vw-1.5rem))]"
				>
					<MapInfoContent variant="popover" />
				</PopoverContent>
			</Popover>
		</div>
	);
}
