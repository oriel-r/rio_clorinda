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
		label: "Instagram",
		detail: "@oriel.r",
		href: "https://instagram.com/oriel.r",
		icon: IconInstagram,
	},
	{
		id: "website",
		label: "Sitio web",
		detail: "oriel.is-a.dev",
		href: "https://oriel.is-a.dev",
		icon: IconLanguage,
	},
	{
		id: "whatsapp",
		label: "WhatsApp",
		detail: "+54 3718 446327",
		href: "https://wa.me/543718446327",
		icon: IconWhatsApp,
	},
] as const;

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
					className="max-h-[min(30rem,calc(100dvh-1.5rem))] overflow-y-auto"
				>
					<div className="flex flex-col gap-4 p-4">
						<PopoverTitle className="text-sm font-semibold text-foreground">
							Información
						</PopoverTitle>

						<section className="space-y-1">
							<p className="text-xs font-medium text-muted-foreground">
								Mapa
							</p>
							<p className="text-xs leading-relaxed text-muted-foreground">
								Mapa base por{" "}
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
							</p>
						</section>

						<div className="rounded-xl border border-border bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
							<p className="font-semibold text-foreground">
								Datos comunitarios y no oficiales
							</p>
							<p className="mt-1">
								Esta app usa datos y reportes de la comunidad. No es una
								fuente oficial ni debe tomarse como referencia principal para
								decisiones de seguridad.
							</p>
						</div>

						<section className="space-y-1">
							<p className="text-xs font-medium text-muted-foreground">
								Contacto
							</p>
							<ul className="space-y-0.5">
								{CONTACT_LINKS.map((contact) => {
									const Icon = contact.icon;
									return (
										<li key={contact.id}>
											<a
												href={contact.href}
												target="_blank"
												rel="noreferrer noopener"
												className="flex min-h-11 touch-manipulation items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-muted/80"
											>
												<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-foreground/80">
													<Icon className="size-5" aria-hidden="true" />
												</span>
												<span className="min-w-0 flex-1">
													<span className="block text-xs text-muted-foreground">
														{contact.label}
													</span>
													<span className="block truncate text-sm font-medium text-foreground">
														{contact.detail}
													</span>
												</span>
											</a>
										</li>
									);
								})}
							</ul>
						</section>
					</div>
				</PopoverContent>
			</Popover>
		</div>
	);
}
