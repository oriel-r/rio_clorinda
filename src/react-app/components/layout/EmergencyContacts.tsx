import { useId, useState } from "react";
import IconAdd from "~icons/material-symbols/add-rounded";
import IconEmergency from "~icons/material-symbols/e911-emergency-rounded";
import IconBolt from "~icons/material-symbols/electric-bolt-rounded";
import IconFireDepartment from "~icons/material-symbols/local-fire-department-rounded";
import IconLocalPolice from "~icons/material-symbols/local-police-rounded";
import IconMedicalServices from "~icons/material-symbols/medical-services-rounded";
import IconPhoneInTalk from "~icons/material-symbols/phone-in-talk-rounded";
import IconRemove from "~icons/material-symbols/remove-rounded";
import IconShield from "~icons/material-symbols/shield-rounded";
import IconWhatsApp from "~icons/simple-icons/whatsapp";
import { cn } from "@/lib/utils";

export type EmergencyContactChannel = "phone" | "whatsapp";

export interface EmergencyPhoneNumber {
	display: string;
	href: string;
	detail?: string;
	channel?: EmergencyContactChannel;
}

export interface EmergencyContact {
	id: string;
	label: string;
	icon: typeof IconLocalPolice;
	numbers: readonly EmergencyPhoneNumber[];
}

const EMERGENCY_CONTACTS: readonly EmergencyContact[] = [
	{
		id: "comando-emergencia",
		label: "Comando de Emergencia",
		icon: IconEmergency,
		numbers: [
			{
				display: "3718 688777",
				href: "https://wa.me/5493718688777",
				channel: "whatsapp",
			},
		],
	},
	{
		id: "defensa-civil",
		label: "Defensa Civil",
		icon: IconShield,
		numbers: [
			{ display: "103", href: "tel:103" },
			{
				display: "3704 434622",
				href: "tel:+543704434622",
				detail: "Línea fija",
			},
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
		id: "refsa",
		label: "Guardia de REFSA",
		icon: IconBolt,
		numbers: [
			{ display: "0810-888-3333", href: "tel:08108883333" },
			{ display: "3704 439800", href: "tel:+543704439800" },
		],
	},
];

const CALL_BUTTON_CLASS =
	"inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2";

function isWhatsAppNumber(number: EmergencyPhoneNumber): boolean {
	return number.channel === "whatsapp";
}

function getContactActionLabel(
	contactLabel: string,
	number: EmergencyPhoneNumber,
): string {
	return isWhatsAppNumber(number)
		? `Escribir por WhatsApp a ${contactLabel} al ${number.display}`
		: `Llamar a ${contactLabel} al ${number.display}`;
}

function getExternalLinkProps(number: EmergencyPhoneNumber) {
	return isWhatsAppNumber(number)
		? ({ target: "_blank", rel: "noreferrer noopener" } as const)
		: undefined;
}

function EmergencyContactCard({ contact }: { contact: EmergencyContact }) {
	const [isExpanded, setIsExpanded] = useState(false);
	const numbersPanelId = useId();
	const Icon = contact.icon;
	const primaryNumber = contact.numbers[0];
	const primaryIsWhatsApp = isWhatsAppNumber(primaryNumber);
	const PrimaryActionIcon = primaryIsWhatsApp ? IconWhatsApp : IconPhoneInTalk;
	const numberWord = contact.numbers.length === 1 ? "número" : "números";

	return (
		<li
			data-testid={`emergency-contact-${contact.id}`}
			className="rounded-2xl bg-surface-tint p-1.5 text-surface-tint-foreground"
		>
			<div className="flex items-center gap-2">
				<button
					type="button"
					aria-expanded={isExpanded}
					aria-controls={isExpanded ? numbersPanelId : undefined}
					aria-label={
						isExpanded
							? `Ocultar ${numberWord} de ${contact.label}`
							: `Ver ${numberWord} de ${contact.label}`
					}
					onClick={() => setIsExpanded((expanded) => !expanded)}
					className="flex min-h-11 min-w-0 flex-1 touch-manipulation items-center gap-2 rounded-xl text-left transition-colors hover:bg-background/50 active:bg-background/70 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
				>
					<span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-background/70 text-foreground">
						<Icon className="size-5" aria-hidden="true" />
					</span>
					<span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
						{contact.label}
					</span>
					<span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-background/70 text-foreground">
						{isExpanded ? (
							<IconRemove className="size-7" aria-hidden="true" />
						) : (
							<IconAdd className="size-7" aria-hidden="true" />
						)}
					</span>
				</button>
				<a
					href={primaryNumber.href}
					{...getExternalLinkProps(primaryNumber)}
					aria-label={getContactActionLabel(contact.label, primaryNumber)}
					className={cn(
						CALL_BUTTON_CLASS,
						"bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80",
					)}
				>
					<PrimaryActionIcon className="size-5" aria-hidden="true" />
				</a>
			</div>
			{isExpanded && (
				<div id={numbersPanelId} className="mt-1.5 space-y-1">
					{contact.numbers.map((number, index) => {
						const numberIsWhatsApp = isWhatsAppNumber(number);
						const ActionIcon = numberIsWhatsApp
							? IconWhatsApp
							: IconPhoneInTalk;
						return (
							<a
								key={number.href}
								href={number.href}
								{...getExternalLinkProps(number)}
								aria-label={getContactActionLabel(contact.label, number)}
								className={cn(
									"flex min-h-11 touch-manipulation items-center justify-between gap-2 rounded-xl px-3 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
									index === 0
										? "bg-background/70 text-base font-bold text-foreground hover:bg-background active:bg-background"
										: "text-sm font-medium text-muted-foreground hover:bg-background/50 hover:text-foreground active:bg-background/60",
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
								<ActionIcon className="size-5 shrink-0" aria-hidden="true" />
							</a>
						);
					})}
				</div>
			)}
		</li>
	);
}

export function EmergencyContactsList() {
	return (
		<ul aria-label="Teléfonos útiles de Clorinda" className="space-y-2">
			{EMERGENCY_CONTACTS.map((contact) => (
				<EmergencyContactCard key={contact.id} contact={contact} />
			))}
		</ul>
	);
}
