import { useId, useState } from "react";
import IconCheck from "~icons/material-symbols/check-rounded";
import IconClose from "~icons/material-symbols/close-rounded";
import IconMyLocation from "~icons/material-symbols/my-location-rounded";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
	CREATABLE_MARKER_TYPE_META,
	getMarkerTypeMeta,
	MARKER_GROUP_LABELS,
	type MarkerTypeMeta,
} from "@/features/markers/marker-types";
import type { MarkerDraft } from "@/features/markers/marker-placement.store";
import {
	MAX_MARKER_DESCRIPTION_LENGTH,
	type CreatableMarkerType,
} from "../../../../shared/markers";

export interface MarkerCreateSheetProps {
	isPlacing: boolean;
	draft: MarkerDraft | null;
	isLocatingUserLocation: boolean;
	locationError: string | null;
	isSaving: boolean;
	saveError: string | null;
	compact: boolean;
	onSelectType: (type: CreatableMarkerType) => void;
	onBackToTypePicker: () => void;
	onLocateAgain: () => void;
	onCancel: () => void;
	onSave: (description: string) => void;
}

const HAZARD_TYPES = CREATABLE_MARKER_TYPE_META.filter(
	(meta) => meta.group === "hazard",
);
const AID_TYPES = CREATABLE_MARKER_TYPE_META.filter(
	(meta) => meta.group === "aid",
);

function TypeIcon({ meta, sizeClass }: { meta: MarkerTypeMeta; sizeClass: string }) {
	const Icon = meta.icon;
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center justify-center rounded-full text-white shadow-sm",
				sizeClass,
			)}
			style={{ backgroundColor: meta.colorHex }}
			aria-hidden="true"
		>
			<Icon className="size-6" aria-hidden="true" />
		</span>
	);
}

export function MarkerCreateSheet({
	isPlacing,
	draft,
	isLocatingUserLocation,
	locationError,
	isSaving,
	saveError,
	compact,
	onSelectType,
	onBackToTypePicker,
	onLocateAgain,
	onCancel,
	onSave,
}: MarkerCreateSheetProps) {
	const [description, setDescription] = useState("");
	const titleId = useId();
	const descriptionId = useId();
	const counterId = useId();

	const [prevIsPlacing, setPrevIsPlacing] = useState(isPlacing);
	if (prevIsPlacing !== isPlacing) {
		setPrevIsPlacing(isPlacing);
		if (!isPlacing) {
			setDescription("");
		}
	}

	if (!isPlacing) {
		return null;
	}

	const draftMeta = draft ? getMarkerTypeMeta(draft.type) : null;
	const hasPosition = draft?.position != null;
	const confirmStatus = isLocatingUserLocation
		? "Obteniendo tu ubicación…"
		: hasPosition
			? "Ubicación lista · tocá el mapa para mover el punto"
			: "Tocá el mapa para ubicar el punto";

	return (
		<section
			role="dialog"
			aria-modal="false"
			aria-labelledby={titleId}
			className={cn(
				"fixed z-30 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl",
				compact
					? "inset-x-3 bottom-[calc(var(--mobile-bottom-bar-height,3.75rem)+env(safe-area-inset-bottom,0px)+0.75rem)] max-h-[min(72dvh,38rem)]"
					: "bottom-4 left-4 max-h-[calc(100dvh-2rem)] w-[min(22rem,calc(100vw-2rem))]",
			)}
		>
			{!draftMeta ? (
				<div className="p-4">
					<div className="flex items-start justify-between gap-3">
						<div className="min-w-0 flex-1">
							<h2 id={titleId} className="text-base font-semibold text-balance">
								¿Qué querés marcar?
							</h2>
							<p className="mt-0.5 text-sm text-muted-foreground">
								Elegí un tipo. La ubicación la podés ajustar antes de guardar.
							</p>
						</div>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label="Cerrar"
							onClick={onCancel}
							className="size-11 shrink-0 touch-manipulation rounded-xl"
						>
							<IconClose className="size-5" aria-hidden="true" />
						</Button>
					</div>

					<h3 className="mt-4 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
						{MARKER_GROUP_LABELS.hazard}
					</h3>
					<div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label={MARKER_GROUP_LABELS.hazard}>
						{HAZARD_TYPES.map((meta) => (
							<button
								key={meta.id}
								type="button"
								role="radio"
								aria-checked={false}
								aria-label={`${meta.label}. ${meta.hint}`}
								onClick={() => onSelectType(meta.id as CreatableMarkerType)}
								className="flex min-h-28 touch-manipulation flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-background p-2 text-center transition-transform focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95"
							>
								<TypeIcon meta={meta} sizeClass="size-12" />
								<span className="text-[0.8125rem] leading-tight font-semibold">
									{meta.label}
								</span>
								<span className="sr-only">{meta.hint}</span>
							</button>
						))}
					</div>

					<h3 className="mt-4 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
						{MARKER_GROUP_LABELS.aid}
					</h3>
					<div className="mt-2 flex flex-col gap-2" role="radiogroup" aria-label={MARKER_GROUP_LABELS.aid}>
						{AID_TYPES.map((meta) => (
							<button
								key={meta.id}
								type="button"
								role="radio"
								aria-checked={false}
								aria-label={`${meta.label}. ${meta.hint}`}
								onClick={() => onSelectType(meta.id as CreatableMarkerType)}
								className="flex min-h-16 touch-manipulation items-center gap-3 rounded-2xl border border-border bg-background p-3 text-left transition-transform focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-[0.98]"
							>
								<TypeIcon meta={meta} sizeClass="size-12" />
								<span className="min-w-0">
									<span className="block text-sm font-semibold">{meta.label}</span>
									<span className="block text-sm text-muted-foreground">
										{meta.hint}
									</span>
								</span>
							</button>
						))}
					</div>
				</div>
			) : (
				<div className="p-4">
					<div className="flex items-start gap-3">
						<TypeIcon meta={draftMeta} sizeClass="size-11" />
						<div className="min-w-0 flex-1">
							<h2 id={titleId} className="text-base font-semibold text-balance">
								{draftMeta.label}
							</h2>
							<p role="status" className="mt-0.5 text-sm text-muted-foreground">
								{confirmStatus}
							</p>
						</div>
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={onBackToTypePicker}
							className="min-h-11 shrink-0 touch-manipulation px-2 text-sm"
						>
							Cambiar
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label="Cerrar"
							onClick={onCancel}
							className="size-11 shrink-0 touch-manipulation rounded-xl"
						>
							<IconClose className="size-5" aria-hidden="true" />
						</Button>
					</div>

					{locationError && !hasPosition && (
						<div className="mt-3">
							<p role="alert" className="text-sm text-destructive">
								{locationError}
							</p>
							<Button
								type="button"
								variant="outline"
								onClick={onLocateAgain}
								disabled={isLocatingUserLocation}
								className="mt-2 min-h-11 w-full touch-manipulation text-base"
							>
								<IconMyLocation className="size-5" aria-hidden="true" />
								Usar mi ubicación
							</Button>
						</div>
					)}

					<div className="mt-3">
						<div className="flex items-baseline justify-between gap-2">
							<label htmlFor={descriptionId} className="text-sm font-medium">
								Descripción breve{" "}
								<span className="font-normal text-muted-foreground">(opcional)</span>
							</label>
							<span
								id={counterId}
								className="shrink-0 text-xs text-muted-foreground tabular-nums"
								aria-hidden="true"
							>
								{description.length}/{MAX_MARKER_DESCRIPTION_LENGTH}
							</span>
						</div>
						<textarea
							id={descriptionId}
							value={description}
							onChange={(event) => setDescription(event.target.value)}
							placeholder={draftMeta.descriptionPlaceholder}
							rows={2}
							maxLength={MAX_MARKER_DESCRIPTION_LENGTH}
							aria-describedby={counterId}
							autoComplete="off"
							className="mt-1.5 w-full resize-none rounded-xl border border-input bg-background px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
						/>
					</div>

					{saveError && (
						<p role="alert" className="mt-3 text-sm text-destructive">
							{saveError}
						</p>
					)}

					<div className="mt-3 flex gap-2 pb-[env(safe-area-inset-bottom,0px)]">
						<Button
							type="button"
							variant="outline"
							onClick={onCancel}
							disabled={isSaving}
							className="min-h-12 flex-1 touch-manipulation text-base"
						>
							Cancelar
						</Button>
						<Button
							type="button"
							onClick={() => onSave(description)}
							disabled={!hasPosition || isSaving}
							className="min-h-12 flex-[2] touch-manipulation text-base"
						>
							<IconCheck className="size-5" aria-hidden="true" />
							{isSaving ? "Guardando…" : "Guardar punto"}
						</Button>
					</div>
				</div>
			)}
		</section>
	);
}
