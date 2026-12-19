import { type CSSProperties, useId, useRef, useState } from "react";
import IconCheck from "~icons/material-symbols/check-rounded";
import IconClose from "~icons/material-symbols/close-rounded";
import IconPhotoCamera from "~icons/material-symbols/photo-camera-rounded";
import IconPhotoLibrary from "~icons/material-symbols/photo-library";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { MOBILE_DRAWER_CONTENT_CLASS } from "@/components/layout/mobile-drawer";
import { TurnstileWidget } from "@/features/markers/components/TurnstileWidget";
import { cn } from "@/lib/utils";
import {
	ImageProcessingError,
	processImageFile,
} from "@/features/media/process-image";
import {
	CREATABLE_MARKER_TYPE_META,
	getMarkerTypeMeta,
	MARKER_GROUP_LABELS,
	type MarkerTypeMeta,
} from "@/features/markers/marker-types";
import type { MarkerDraft } from "@/features/markers/marker-placement.store";
import { MAX_MARKER_IMAGES } from "../../../../shared/media";
import {
	MAX_MARKER_DESCRIPTION_LENGTH,
	type CreatableMarkerType,
} from "../../../../shared/markers";

const COMPACT_SHEET_STYLE = {
	bottom: "var(--mobile-drawer-bottom-offset)",
	maxHeight: "min(72dvh, 38rem)",
} satisfies CSSProperties;

const FLOATING_SHEET_STYLE = {
	bottom: "1rem",
	left: "1rem",
	right: "auto",
	width: "min(22rem, calc(100vw - 2rem))",
	maxHeight: "calc(100dvh - 2rem)",
	borderRadius: "calc(var(--radius) * 1.8)",
	border: "1px solid var(--border)",
} satisfies CSSProperties;

export interface MarkerCreateSheetProps {
	isPlacing: boolean;
	draft: MarkerDraft | null;
	isLocatingUserLocation: boolean;
	isSaving: boolean;
	saveError: string | null;
	needsHumanVerification?: boolean;
	isVerifyingHuman?: boolean;
	humanVerificationError?: string | null;
	turnstileAttempt?: number;
	compact: boolean;
	onSelectType: (type: CreatableMarkerType) => void;
	onBackToTypePicker: () => void;
	onCancel: () => void;
	onSave: (description: string, photos: File[]) => void;
	onHumanToken?: (token: string) => void;
	onHumanVerificationFailure?: () => void;
}

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "").trim();

type PhotoStatus = "processing" | "ready" | "error";

interface PhotoDraft {
	id: string;
	file: File | null;
	previewUrl: string;
	status: PhotoStatus;
	error: string | null;
}

function formatPhotoSize(bytes: number): string {
	if (bytes < 1024 * 1024) {
		return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
	isSaving,
	saveError,
	needsHumanVerification = false,
	isVerifyingHuman = false,
	humanVerificationError = null,
	turnstileAttempt = 0,
	compact,
	onSelectType,
	onBackToTypePicker,
	onCancel,
	onSave,
	onHumanToken,
	onHumanVerificationFailure,
}: MarkerCreateSheetProps) {
	const [description, setDescription] = useState("");
	const [photos, setPhotos] = useState<PhotoDraft[]>([]);
	const [photoError, setPhotoError] = useState<string | null>(null);
	const cameraInputRef = useRef<HTMLInputElement>(null);
	const galleryInputRef = useRef<HTMLInputElement>(null);
	const descriptionId = useId();
	const counterId = useId();

	const [lastOpenDraft, setLastOpenDraft] = useState<MarkerDraft | null>(draft);
	if (isPlacing && draft !== lastOpenDraft) {
		setLastOpenDraft(draft);
	}

	const clearForm = () => {
		setDescription("");
		setPhotoError(null);
		setPhotos((current) => {
			if (current.length === 0) {
				return current;
			}
			for (const photo of current) {
				URL.revokeObjectURL(photo.previewUrl);
			}
			return [];
		});
	};

	const [prevIsPlacing, setPrevIsPlacing] = useState(isPlacing);
	if (prevIsPlacing !== isPlacing) {
		setPrevIsPlacing(isPlacing);
		if (isPlacing) {
			clearForm();
		}
	}

	const handlePhotoFiles = async (files: File[]) => {
		if (files.length === 0) {
			return;
		}
		const remaining = MAX_MARKER_IMAGES - photos.length;
		if (remaining <= 0) {
			setPhotoError(
				`Ya agregaste el máximo de ${MAX_MARKER_IMAGES} fotos por marcador.`,
			);
			return;
		}
		const accepted = files.slice(0, remaining);
		setPhotoError(
			files.length > remaining
				? `Solo se pueden agregar ${remaining} foto${remaining === 1 ? "" : "s"} más.`
				: null,
		);

		const drafts: PhotoDraft[] = accepted.map((file) => ({
			id: crypto.randomUUID(),
			file: null,
			previewUrl: URL.createObjectURL(file),
			status: "processing",
			error: null,
		}));
		setPhotos((current) => [...current, ...drafts]);

		for (const [index, draft] of drafts.entries()) {
			const originalFile = accepted[index];
			try {
				const processed = await processImageFile(originalFile);
				setPhotos((current) =>
					current.map((photo) =>
						photo.id === draft.id
							? { ...photo, file: processed, status: "ready" as const }
							: photo,
					),
				);
			} catch (cause) {
				setPhotos((current) =>
					current.map((photo) =>
						photo.id === draft.id
							? {
									...photo,
									status: "error" as const,
									error:
										cause instanceof ImageProcessingError
											? cause.message
											: "No se pudo procesar la imagen. Probá con otra foto.",
								}
							: photo,
					),
				);
			}
		}
	};

	const handleRemovePhoto = (id: string) => {
		setPhotos((current) => {
			const photo = current.find((item) => item.id === id);
			if (photo) {
				URL.revokeObjectURL(photo.previewUrl);
			}
			return current.filter((item) => item.id !== id);
		});
	};

	const hasPhotoIssues = photos.some((photo) => photo.status !== "ready");
	const readyPhotos = photos
		.map((photo) => photo.file)
		.filter((file): file is File => file !== null);
	const photoActionsDisabled =
		needsHumanVerification ||
		isSaving ||
		photos.length >= MAX_MARKER_IMAGES;

	const shownDraft = isPlacing ? draft : lastOpenDraft;
	const draftMeta = shownDraft ? getMarkerTypeMeta(shownDraft.type) : null;
	const hasPosition = shownDraft?.position != null;
	const confirmStatus = isLocatingUserLocation
		? "Obteniendo tu ubicación…"
		: hasPosition
			? "Ubicación lista · tocá el mapa para mover el punto"
			: "Tocá el mapa para ubicar el punto";

	return (
		<Drawer
			open={isPlacing}
			onOpenChange={(open) => {
				if (!open) {
					onCancel();
				}
			}}
			onOpenChangeComplete={(open) => {
				if (!open) {
					clearForm();
				}
			}}
			swipeDirection="down"
			showSwipeHandle={compact}
			modal={false}
			disablePointerDismissal
		>
			<DrawerContent
				className={cn(
					MOBILE_DRAWER_CONTENT_CLASS,
					"shadow-xl",
				)}
				style={compact ? COMPACT_SHEET_STYLE : FLOATING_SHEET_STYLE}
			>
			{!draftMeta ? (
				<>
					<DrawerHeader className="flex shrink-0 flex-row items-start justify-between gap-3 px-4 pt-3 pb-1.5 text-left">
						<div className="min-w-0 flex-1 space-y-0.5 text-left">
							<DrawerTitle className="text-base font-semibold text-balance text-foreground">
								¿Qué querés marcar?
							</DrawerTitle>
							<DrawerDescription className="text-xs text-muted-foreground">
								Elegí un tipo. La ubicación la podés ajustar antes de guardar.
							</DrawerDescription>
						</div>
						<DrawerClose
							render={
								<Button
									type="button"
									variant="ghost"
									size="icon"
									aria-label="Cerrar"
									className="size-11 shrink-0 touch-manipulation rounded-xl"
								/>
							}
						>
							<IconClose className="size-5" aria-hidden="true" />
						</DrawerClose>
					</DrawerHeader>

					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-4">
						<h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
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
									className="flex min-h-28 touch-manipulation flex-col items-center justify-center gap-2 rounded-2xl bg-surface-tint p-2 text-center text-surface-tint-foreground transition-[transform,background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95 active:bg-foreground/10"
								>
									<TypeIcon meta={meta} sizeClass="size-12" />
									<span className="text-sm leading-tight font-semibold">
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
									className="flex min-h-16 touch-manipulation items-center gap-3 rounded-2xl bg-surface-tint p-3 text-left text-surface-tint-foreground transition-[transform,background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-[0.98] active:bg-foreground/10"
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
				</>
			) : (
				<>
					<DrawerHeader className="flex shrink-0 flex-row items-start gap-3 px-4 pt-3 pb-1.5 text-left">
						<TypeIcon meta={draftMeta} sizeClass="size-11" />
						<div className="min-w-0 flex-1 space-y-0.5 text-left">
							<DrawerTitle className="text-base font-semibold text-balance text-foreground">
								{draftMeta.label}
							</DrawerTitle>
							<DrawerDescription role="status" className="text-xs text-muted-foreground">
								{confirmStatus}
							</DrawerDescription>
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
						<DrawerClose
							render={
								<Button
									type="button"
									variant="ghost"
									size="icon"
									aria-label="Cerrar"
									className="size-11 shrink-0 touch-manipulation rounded-xl"
								/>
							}
						>
							<IconClose className="size-5" aria-hidden="true" />
						</DrawerClose>
					</DrawerHeader>

					<div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pt-2 pb-4">
						<div>
							<div className="flex items-baseline justify-between gap-2">
								<span className="text-sm font-medium">
									Fotos{" "}
									<span className="font-normal text-muted-foreground">
										(opcional)
									</span>
								</span>
								<span className="shrink-0 text-xs text-muted-foreground tabular-nums" aria-hidden="true">
									{photos.length}/{MAX_MARKER_IMAGES}
								</span>
							</div>

							<input
								ref={cameraInputRef}
								type="file"
								accept="image/*"
								capture="environment"
								disabled={needsHumanVerification || isSaving}
								className="sr-only"
								tabIndex={-1}
								aria-hidden="true"
								onChange={(event) => {
									const files = Array.from(event.target.files ?? []);
									event.target.value = "";
									void handlePhotoFiles(files);
								}}
							/>
							<input
								ref={galleryInputRef}
								type="file"
								accept="image/*"
								multiple
								disabled={needsHumanVerification || isSaving}
								className="sr-only"
								tabIndex={-1}
								aria-hidden="true"
								onChange={(event) => {
									const files = Array.from(event.target.files ?? []);
									event.target.value = "";
									void handlePhotoFiles(files);
								}}
							/>

							<div className="mt-2 grid grid-cols-2 gap-2">
								<button
									type="button"
									aria-label="Tomar foto"
									onClick={() => cameraInputRef.current?.click()}
									disabled={photoActionsDisabled}
									className="flex min-h-28 touch-manipulation flex-col items-center justify-center gap-1.5 rounded-2xl bg-primary px-2 py-3 text-center text-primary-foreground transition-[transform,background-color] hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95 active:bg-primary/80 disabled:pointer-events-none disabled:opacity-50"
								>
									<span className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-foreground/15">
										<IconPhotoCamera className="size-6" aria-hidden="true" />
									</span>
									<span className="text-sm leading-tight font-semibold">
										Tomar foto
									</span>
									<span className="text-xs leading-tight text-primary-foreground/80">
										Usá la cámara
									</span>
								</button>
								<button
									type="button"
									aria-label="Elegir de la galería"
									onClick={() => galleryInputRef.current?.click()}
									disabled={photoActionsDisabled}
									className="flex min-h-28 touch-manipulation flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface-tint px-2 py-3 text-center text-surface-tint-foreground transition-[transform,background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95 active:bg-foreground/10 disabled:pointer-events-none disabled:opacity-50"
								>
									<span className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-background/70 text-primary">
										<IconPhotoLibrary className="size-6" aria-hidden="true" />
									</span>
									<span className="text-sm leading-tight font-semibold text-foreground">
										Elegir de la galería
									</span>
									<span className="text-xs leading-tight text-muted-foreground">
										Hasta {MAX_MARKER_IMAGES} fotos
									</span>
								</button>
							</div>

							{photos.length > 0 && (
								<ul className="mt-3 grid grid-cols-3 gap-2">
									{photos.map((photo) => (
										<li key={photo.id} className="min-w-0">
											<div className="relative">
												<img
													src={photo.previewUrl}
													alt="Foto agregada al marcador"
													className="aspect-square w-full rounded-xl object-cover"
												/>
												<Button
													type="button"
													variant="outline"
													size="icon"
													aria-label="Quitar foto"
													onClick={() => handleRemovePhoto(photo.id)}
													disabled={needsHumanVerification || isSaving}
													className="absolute top-1 right-1 size-11 touch-manipulation rounded-full bg-background/90"
												>
													<IconClose className="size-4" aria-hidden="true" />
												</Button>
											</div>
											{photo.status === "processing" && (
												<p className="mt-1 text-xs text-muted-foreground">
													Procesando…
												</p>
											)}
											{photo.status === "ready" && photo.file && (
												<p className="mt-1 text-xs text-muted-foreground tabular-nums">
													{formatPhotoSize(photo.file.size)}
												</p>
											)}
											{photo.status === "error" && (
												<p className="mt-1 text-xs text-destructive">
													{photo.error}
												</p>
											)}
										</li>
									))}
								</ul>
							)}

							{photoError && (
								<p role="alert" className="mt-2 text-sm text-destructive">
									{photoError}
								</p>
							)}
						</div>

						<div>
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
								disabled={needsHumanVerification || isSaving}
								placeholder={draftMeta.descriptionPlaceholder}
								rows={2}
								maxLength={MAX_MARKER_DESCRIPTION_LENGTH}
								aria-describedby={counterId}
								autoComplete="off"
								className="mt-1.5 w-full resize-none rounded-xl border border-input bg-background px-3 py-2.5 text-base text-foreground placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
							/>
						</div>

						{needsHumanVerification && (
							<div>
								<p className="text-sm text-muted-foreground">
									Verificá que sos una persona para continuar.
								</p>
								<div className="mt-2">
									<TurnstileWidget
										siteKey={TURNSTILE_SITE_KEY}
										attemptKey={turnstileAttempt}
										onToken={(token) => onHumanToken?.(token)}
										onFailure={() => onHumanVerificationFailure?.()}
									/>
								</div>
								{isVerifyingHuman && (
									<p role="status" className="mt-1 text-xs text-muted-foreground">
										Verificando…
									</p>
								)}
								{humanVerificationError && (
									<p role="alert" className="mt-1 text-sm text-destructive">
										{humanVerificationError}
									</p>
								)}
							</div>
						)}

						{saveError && (
							<p role="alert" className="text-sm text-destructive">
								{saveError}
							</p>
						)}
					</div>

					<div className="flex shrink-0 gap-2 border-t border-border px-4 pt-3 pb-4">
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
							onClick={() => onSave(description, readyPhotos)}
							disabled={
								isSaving ||
								hasPhotoIssues ||
								needsHumanVerification ||
								isVerifyingHuman
							}
							className="min-h-12 flex-[2] touch-manipulation text-base"
						>
							<IconCheck className="size-5" aria-hidden="true" />
							{isVerifyingHuman
								? "Verificando…"
								: isSaving
									? "Guardando…"
									: needsHumanVerification
										? "Verificá para continuar"
										: "Guardar punto"}
						</Button>
					</div>
				</>
			)}
			</DrawerContent>
		</Drawer>
	);
}
