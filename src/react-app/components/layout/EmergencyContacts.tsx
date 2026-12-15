import IconBolt from "~icons/material-symbols/electric-bolt-rounded";
import IconFireDepartment from "~icons/material-symbols/local-fire-department-rounded";
import IconLocalPolice from "~icons/material-symbols/local-police-rounded";
import IconMedicalServices from "~icons/material-symbols/medical-services-rounded";
import IconPhoneInTalk from "~icons/material-symbols/phone-in-talk-rounded";
import { cn } from "@/lib/utils";

export interface EmergencyPhoneNumber {
	display: string;
	href: string;
	detail?: string;
}

export interface EmergencyContact {
	id: string;
	label: string;
	icon: typeof IconLocalPolice;
	numbers: readonly EmergencyPhoneNumber[];
}

const EMERGENCY_CONTACTS: readonly EmergencyContact[] = [
	{
		id: "policia",
		label: "Policía",
		icon: IconLocalPolice,
		numbers: [
			{ display: "911", href: "tel:911" },
			{
				display: "(03718) 424-924",
				href: "tel:+543718424924",
				detail: "Comisaría Territorios Nacionales",
			},
		],
	},
	{
		id: "sipec",
		label: "SIPEC",
		icon: IconMedicalServices,
		numbers: [
			{ display: "107", href: "tel:107" },
			{
				display: "(03718) 42-2800",
				href: "tel:+543718422800",
				detail: "Hospital Clorinda",
			},
			{
				display: "(03718) 42-1782",
				href: "tel:+543718421782",
				detail: "Hospital Clorinda",
			},
		],
	},
	{
		id: "refsa",
		label: "Guardia de REFSA",
		icon: IconBolt,
		numbers: [
			{ display: "0810-888-3333", href: "tel:08108883333" },
			{ display: "3704 439800", href: "tel:+543704439800" },
		],
	},
	{
		id: "bomberos",
		label: "Bomberos",
		icon: IconFireDepartment,
		numbers: [
			{ display: "3718 562269", href: "tel:+543718562269" },
			{ display: "3718 589224", href: "tel:+543718589224" },
		],
	},
];

export function EmergencyContactsList() {
	return (
		<ul aria-label="Números de interés de Clorinda" className="space-y-2">
			{EMERGENCY_CONTACTS.map((contact) => {
				const Icon = contact.icon;
				return (
					<li
						key={contact.id}
						data-testid={`emergency-contact-${contact.id}`}
						className="rounded-2xl border border-border bg-card/80 p-3"
					>
						<span className="flex items-center gap-2">
							<span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
								<Icon className="size-5" aria-hidden="true" />
							</span>
							<span className="text-sm font-semibold text-foreground">
								{contact.label}
							</span>
						</span>
						<span className="mt-2 block space-y-1">
							{contact.numbers.map((number, index) => (
								<a
									key={number.href}
									href={number.href}
									aria-label={`Llamar a ${contact.label} al ${number.display}`}
									className={cn(
										"flex min-h-11 touch-manipulation items-center justify-between gap-2 rounded-xl px-3 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
										index === 0
											? "bg-muted/70 text-base font-bold text-foreground hover:bg-muted active:bg-muted"
											: "text-sm font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground active:bg-muted/70",
									)}
								>
									<span className="min-w-0">
										{number.detail && (
											<span className="block truncate text-xs font-normal">
												{number.detail}
											</span>
										)}
										<span className="tabular-nums">{number.display}</span>
									</span>
									<IconPhoneInTalk
										className="size-5 shrink-0"
										aria-hidden="true"
									/>
								</a>
							))}
						</span>
					</li>
				);
			})}
		</ul>
	);
}
