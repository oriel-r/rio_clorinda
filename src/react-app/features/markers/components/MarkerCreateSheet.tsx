import {
	type CSSProperties,
	type FormEvent,
	useId,
	useRef,
	useState,
} from "react";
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
import { useDesktopSidebarStore } from "@/stores/desktop-sidebar.store";
import {
	ImageProcessingError,
	processImageFile,
} from "@/features/media/process-image";
import {
	CREATABLE_MARKER_TYPE_META,
	DONATION_CATEGORY_OPTIONS,
	getMarkerTypeMeta,
	MARKER_GROUP_LABELS,
	type MarkerTypeMeta,
} from "@/features/markers/marker-types";
import type { MarkerDraft } from "@/features/markers/marker-placement.store";
import { MAX_MARKER_IMAGES } from "../../../../shared/media";
import {
	isDonationMarkerType,
	MAX_MARKER_DESCRIPTION_LENGTH,
	MAX_MARKER_PHONE_INPUT_LENGTH,
	normalizeMarkerPhone,
	type CreatableMarkerType,
	type DonationCategory,
} from "../../../../shared/markers";

const COMPACT_SHEET_STYLE = {
	bottom: "var(--mobile-drawer-bottom-offset)",
	height: "clamp(28rem, 58dvh, 31rem)",
} satisfies CSSProperties;

const DESKTOP_DRAWER_SHEET_STYLE = {
	top: 0,
	bottom: 0,
	left: "var(--desktop-rail-width, 4.5rem)",
	right: "auto",
	width: "var(--desktop-drawer-width, min(23rem, calc(100vw - 9.5rem)))",
	height: "100dvh",
	maxHeight: "100dvh",
	borderRadius: 0,
	borderTop: "none",
	borderBottom: "none",
	borderLeft: "none",
	borderRight: "1px solid var(--border)",
} satisfies CSSProperties;

const STEP_PANEL_BASE_CLASS =
	"col-start-1 row-start-1 flex min-h-0 flex-col motion-safe:transition-[transform,opacity] motion-safe:duration-[320ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]";

type CreateStep = "type" | "details";

export interface MarkerCreateSubmission {
	description: string;
	photos: File[];
	contactPhone?: string;
	donationCategories?: DonationCategory[];
}

export interface MarkerCreateSheetProps {
	isPlacing: boolean;
	draft: MarkerDraft | null;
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
	onSave: (submission: MarkerCreateSubmission) => void;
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

const HAZARD_TYPES = CREATABLE_MARKER_TYPE_META.filter(
	(meta) => meta.group === "hazard",
);
const AID_TYPES = CREATABLE_MARKER_TYPE_META.filter(
	(meta) => meta.group === "aid",
);

function TypeIcon({
	meta,
	sizeClass,
	iconClass = "size-6",
}: {
	meta: MarkerTypeMeta;
	sizeClass: string;
	iconClass?: string;
}) {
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
			<Icon className={iconClass} aria-hidden="true" />
		</span>
	);
}

export function MarkerCreateSheet({
	isPlacing,
	draft,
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
	const [contactPhone, setContactPhone] = useState("");
	const [donationCategories, setDonationCategories] = useState<
		DonationCategory[]
	>([]);
	const [phoneTouched, setPhoneTouched] = useState(false);
	const [submitAttempted, setSubmitAttempted] = useState(false);
	const [photos, setPhotos] = useState<PhotoDraft[]>([]);
	const [photoError, setPhotoError] = useState<string | null>(null);
	const cameraInputRef = useRef<HTMLInputElement>(null);
	const galleryInputRef = useRef<HTMLInputElement>(null);
	const phoneInputRef = useRef<HTMLInputElement>(null);
	const firstCategoryInputRef = useRef<HTMLInputElement>(null);
	const descriptionId = useId();
	const counterId = useId();
	const phoneId = useId();
	const phoneHintId = useId();
	const phoneErrorId = useId();
	const categoriesErrorId = useId();
	const activeDesktopSection = useDesktopSidebarStore(
		(state) => state.activeSection,
	);
	const isInPlaceHandoff = !compact && activeDesktopSection !== null;

	const [lastOpenDraft, setLastOpenDraft] = useState<MarkerDraft | null>(draft);
	if (isPlacing && draft !== lastOpenDraft) {
		setLastOpenDraft(draft);
	}

	const clearForm = () => {
		setDescription("");
		setContactPhone("");
		setDonationCategories([]);
		setPhoneTouched(false);
		setSubmitAttempted(false);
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
	const step: CreateStep = draftMeta ? "details" : "type";
	const [lastDetailsMeta, setLastDetailsMeta] =
		useState<MarkerTypeMeta | null>(null);
	if (draftMeta && draftMeta !== lastDetailsMeta) {
		setLastDetailsMeta(draftMeta);
	}
	const detailsMeta = draftMeta ?? lastDetailsMeta;

	const hasPhotos = photos.length > 0;
	const isProcessingPhoto = photos.some((photo) => photo.status === "processing");
	const photoFailure = photos.find((photo) => photo.status === "error")?.error;
	const isDonationPoint = detailsMeta
		? isDonationMarkerType(detailsMeta.id)
		: false;
	const normalizedPhone = normalizeMarkerPhone(contactPhone);
	const phoneError = !contactPhone.trim()
		? "Ingresá un teléfono de contacto."
		: !normalizedPhone
			? "Ingresá un teléfono válido con código de área (ej. 3718 562269 o +595 981 123456)."
			: null;
	const showPhoneError = Boolean(phoneError && (submitAttempted || phoneTouched));
	const showCategoriesError =
		submitAttempted && donationCategories.length === 0;
	const fieldsDisabled = needsHumanVerification || isSaving;

	const toggleDonationCategory = (category: DonationCategory) => {
		setDonationCategories((current) =>
			current.includes(category)
				? current.filter((item) => item !== category)
				: [...current, category],
		);
	};

	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (isDonationPoint) {
			setSubmitAttempted(true);
			if (!normalizedPhone) {
				phoneInputRef.current?.focus();
				return;
			}
			if (donationCategories.length === 0) {
				firstCategoryInputRef.current?.focus();
				return;
			}
			onSave({
				description,
				photos: [],
				contactPhone: normalizedPhone,
				donationCategories,
			});
			return;
		}
		if (hasPhotoIssues) {
			return;
		}
		onSave({ description, photos: readyPhotos });
	};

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
			swipeDirection={compact ? "down" : "left"}
			showSwipeHandle={compact}
			modal={false}
			disablePointerDismissal
		>
			<DrawerContent
				viewportClassName={
					compact ? undefined : isInPlaceHandoff ? "z-[35]" : "z-30"
				}
				className={cn(
					MOBILE_DRAWER_CONTENT_CLASS,
					compact
						? "shadow-xl"
						: "bg-background/95 shadow-[4px_0_24px_rgba(0,0,0,0.08)] backdrop-blur-md",
					isInPlaceHandoff &&
						"![--closed-transform:translate3d(0,0,0)] duration-[220ms] data-ending-style:opacity-0 data-ending-style:duration-[180ms] data-starting-style:opacity-0",
				)}
				style={compact ? COMPACT_SHEET_STYLE : DESKTOP_DRAWER_SHEET_STYLE}
			>
			<div
				data-step={step}
				data-handoff={isInPlaceHandoff ? "in-place" : "slide"}
				className={cn(
					"relative grid min-h-0 flex-1 grid-rows-1 overflow-hidden",
					isInPlaceHandoff &&
						"motion-safe:animate-[drawer-content-in_220ms_var(--ease-drawer)_both]",
				)}
			>
				<div
					data-step-panel="type"
					aria-hidden={step !== "type"}
					inert={step !== "type"}
					className={cn(
						STEP_PANEL_BASE_CLASS,
						step === "type"
							? "translate-x-0 opacity-100"
							: "pointer-events-none -translate-x-full opacity-0",
					)}
				>
					<DrawerHeader
						className={cn(
							"flex shrink-0 flex-row items-start justify-between gap-3 px-4 text-left",
							compact ? "pt-2 pb-1" : "border-b border-border/60 pt-3.5 pb-3",
						)}
					>
							<div className="min-w-0 flex-1 space-y-0.5 text-left">
								<DrawerTitle className="text-base font-semibold text-balance text-foreground">
									¿Qué querés marcar?
								</DrawerTitle>
								<DrawerDescription className="text-xs leading-tight text-muted-foreground">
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

						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1.5 pb-2.5">
							<h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
								{MARKER_GROUP_LABELS.hazard}
							</h3>
							<div className="mt-1.5 grid grid-cols-3 gap-2" role="radiogroup" aria-label={MARKER_GROUP_LABELS.hazard}>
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

							<h3 className="mt-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
								{MARKER_GROUP_LABELS.aid}
							</h3>
							<div className="mt-1.5 flex flex-col gap-2" role="radiogroup" aria-label={MARKER_GROUP_LABELS.aid}>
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
											<span className="block text-sm leading-tight font-semibold">
												{meta.label}
											</span>
											<span className="block text-sm leading-tight text-muted-foreground">
												{meta.hint}
											</span>
										</span>
									</button>
								))}
							</div>
						</div>
				</div>
				<div
					data-step-panel="details"
					aria-hidden={step !== "details"}
					inert={step !== "details"}
					className={cn(
						STEP_PANEL_BASE_CLASS,
						step === "details"
							? "translate-x-0 opacity-100"
							: "pointer-events-none translate-x-full opacity-0",
					)}
				>
					{detailsMeta && (
						<>
						<DrawerHeader
							className={cn(
								"flex shrink-0 flex-row items-center gap-2 px-4 text-left",
								compact ? "pt-2 pb-1" : "border-b border-border/60 pt-3.5 pb-3",
							)}
						>
							<div className="flex min-w-0 flex-1 items-center gap-2">
								<TypeIcon
									meta={detailsMeta}
									sizeClass="size-8"
									iconClass="size-5"
								/>
								<div className="min-w-0 text-left">
									<DrawerTitle className="text-base leading-tight font-semibold text-balance text-foreground">
										{detailsMeta.label}
									</DrawerTitle>
									<DrawerDescription className="sr-only">
										{isDonationPoint
											? "Completá el teléfono, qué se recibe y guardá el punto."
											: "Completá los datos opcionales y guardá el punto."}
									</DrawerDescription>
								</div>
							</div>
							<div className="flex shrink-0 items-center gap-1">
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
							</div>
						</DrawerHeader>

						<form
							noValidate
							onSubmit={handleSubmit}
							className="flex min-h-0 flex-1 flex-col space-y-3 overflow-y-auto overscroll-contain px-4 pt-2 pb-4"
						>
							{isDonationPoint ? (
								<>
									<div>
										<label
											htmlFor={phoneId}
											className="block text-sm leading-tight font-medium"
										>
											Teléfono de contacto{" "}
											<span aria-hidden="true" className="text-destructive">
												*
											</span>
										</label>
										<p
											id={phoneHintId}
											className="mt-0.5 text-xs leading-snug text-muted-foreground"
										>
											Se muestra en el mapa para llamar o escribir por WhatsApp. Ej.: 3718 562269 o +595 981 123456
										</p>
										<input
											ref={phoneInputRef}
											id={phoneId}
											name="contactPhone"
											type="tel"
											inputMode="tel"
											autoComplete="tel"
											enterKeyHint="next"
											required
											maxLength={MAX_MARKER_PHONE_INPUT_LENGTH}
											value={contactPhone}
											onChange={(event) => setContactPhone(event.target.value)}
											onBlur={() => {
												if (contactPhone.trim().length > 0) {
													setPhoneTouched(true);
												}
											}}
											disabled={fieldsDisabled}
											placeholder="Ej.: 3718 562269"
											aria-invalid={showPhoneError ? "true" : "false"}
											aria-describedby={
												showPhoneError
													? `${phoneHintId} ${phoneErrorId}`
													: phoneHintId
											}
											className={cn(
												"mt-2 min-h-11 w-full rounded-xl border bg-background px-3 py-2 text-base leading-tight text-foreground placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
												showPhoneError ? "border-destructive" : "border-input",
											)}
										/>
										{showPhoneError && (
											<p
												id={phoneErrorId}
												role="alert"
												className="mt-1 text-xs text-destructive"
											>
												{phoneError}
											</p>
										)}
									</div>

									<fieldset
										className="min-w-0"
										aria-describedby={
											showCategoriesError ? categoriesErrorId : undefined
										}
									>
										<legend className="text-sm leading-tight font-medium">
											¿Qué se recibe?{" "}
											<span aria-hidden="true" className="text-destructive">
												*
											</span>
										</legend>
										<p className="mt-0.5 text-xs text-muted-foreground">
											Elegí una o más opciones
										</p>
										<div className="mt-2 flex flex-wrap gap-2">
											{DONATION_CATEGORY_OPTIONS.map((option, index) => {
												const checked = donationCategories.includes(option.id);
												return (
													<label
														key={option.id}
														className={cn(
															"inline-flex min-h-11 cursor-pointer touch-manipulation items-center gap-1.5 rounded-full border px-3 py-2 text-sm leading-tight font-medium transition-colors select-none has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring has-[:focus-visible]:outline-offset-2",
															checked
																? "border-emerald-700 bg-emerald-500/15 text-emerald-950 dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-emerald-100"
																: "border-input bg-background text-foreground hover:bg-muted/60",
															fieldsDisabled && "pointer-events-none opacity-60",
														)}
													>
														<input
															ref={index === 0 ? firstCategoryInputRef : undefined}
															type="checkbox"
															name="donationCategories"
															value={option.id}
															checked={checked}
															disabled={fieldsDisabled}
															onChange={() => toggleDonationCategory(option.id)}
															className="sr-only"
														/>
														{checked && (
															<IconCheck
																className="size-4 shrink-0"
																aria-hidden="true"
															/>
														)}
														<span>{option.label}</span>
													</label>
												);
											})}
										</div>
										{showCategoriesError && (
											<p
												id={categoriesErrorId}
												role="alert"
												className="mt-1.5 text-xs text-destructive"
											>
												Elegí al menos una categoría.
											</p>
										)}
									</fieldset>
								</>
							) : (
								<div>
									<div className="flex items-baseline justify-between gap-2">
										<span className="text-sm leading-tight font-medium">
											Fotos{" "}
											<span className="font-normal text-muted-foreground">
												(opcional)
											</span>
										</span>
										{isProcessingPhoto ? (
											<span role="status" className="shrink-0 text-xs text-muted-foreground">
												Procesando…
											</span>
										) : (
											<span className="shrink-0 text-xs text-muted-foreground tabular-nums" aria-hidden="true">
												{photos.length}/{MAX_MARKER_IMAGES}
											</span>
										)}
									</div>

									<input
										ref={cameraInputRef}
										type="file"
										accept="image/*"
										capture="environment"
										disabled={fieldsDisabled}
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
										disabled={fieldsDisabled}
										className="sr-only"
										tabIndex={-1}
										aria-hidden="true"
										onChange={(event) => {
											const files = Array.from(event.target.files ?? []);
											event.target.value = "";
											void handlePhotoFiles(files);
										}}
									/>

									<div className="mt-2 grid grid-cols-2 gap-4">
										<button
											type="button"
											aria-label="Tomar foto"
											onClick={() => cameraInputRef.current?.click()}
											disabled={photoActionsDisabled}
											className={cn(
												"flex touch-manipulation flex-col items-center justify-center gap-0.5 rounded-2xl bg-primary px-2 py-1 text-center text-primary-foreground transition-[transform,background-color] hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95 active:bg-primary/80 disabled:pointer-events-none disabled:opacity-50",
												hasPhotos ? "min-h-16" : "aspect-square",
											)}
										>
											<span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary-foreground/15">
												<IconPhotoCamera className="size-5" aria-hidden="true" />
											</span>
											<span className="text-sm leading-tight font-semibold">
												Tomar foto
											</span>
											{!hasPhotos && (
												<span className="text-xs leading-tight text-primary-foreground/80">
													Usá la cámara
												</span>
											)}
										</button>
										<button
											type="button"
											aria-label="Elegir de la galería"
											onClick={() => galleryInputRef.current?.click()}
											disabled={photoActionsDisabled}
											className={cn(
												"flex touch-manipulation flex-col items-center justify-center gap-0.5 rounded-2xl bg-surface-tint px-2 py-1 text-center text-surface-tint-foreground transition-[transform,background-color] hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:scale-95 active:bg-foreground/10 disabled:pointer-events-none disabled:opacity-50",
												hasPhotos ? "min-h-16" : "aspect-square",
											)}
										>
											<span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-background/70 text-primary">
												<IconPhotoLibrary className="size-5" aria-hidden="true" />
											</span>
											<span className="text-sm leading-tight font-semibold text-foreground">
												Elegir de la galería
											</span>
											{!hasPhotos && (
												<span className="text-xs leading-tight text-muted-foreground">
													Hasta {MAX_MARKER_IMAGES} fotos
												</span>
											)}
										</button>
									</div>

									{hasPhotos && (
										<ul className="mt-2 flex items-center gap-2">
											{photos.map((photo) => (
												<li
													key={photo.id}
													className="relative shrink-0"
													aria-busy={photo.status === "processing"}
												>
													<img
														src={photo.previewUrl}
														alt="Foto agregada al marcador"
														className={cn(
															"size-10 rounded-lg object-cover",
															photo.status === "error" && "ring-2 ring-destructive",
														)}
													/>
													<Button
														type="button"
														variant="outline"
														size="icon"
														aria-label="Quitar foto"
														onClick={() => handleRemovePhoto(photo.id)}
														disabled={fieldsDisabled}
														className="absolute -top-1.5 -right-1.5 size-6 touch-manipulation rounded-full bg-background/95 shadow-sm after:absolute after:-inset-2.5 after:rounded-full"
													>
														<IconClose className="size-3.5" aria-hidden="true" />
													</Button>
												</li>
											))}
										</ul>
									)}

									{photoFailure && (
										<p role="alert" className="mt-1 text-xs text-destructive">
											{photoFailure}
										</p>
									)}

									{photoError && (
										<p role="alert" className="mt-2 text-sm text-destructive">
											{photoError}
										</p>
									)}
								</div>
							)}

							<div>
								<div className="flex items-baseline justify-between gap-2">
									<label htmlFor={descriptionId} className="text-sm leading-tight font-medium">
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
									disabled={fieldsDisabled}
									placeholder={detailsMeta.descriptionPlaceholder}
									rows={2}
									maxLength={MAX_MARKER_DESCRIPTION_LENGTH}
									aria-describedby={counterId}
									autoComplete="off"
									className="mt-2 w-full resize-none rounded-xl border border-input bg-background px-3 py-2 text-base leading-tight text-foreground placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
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

							<div className="mt-auto flex gap-2">
								<Button
									type="button"
									variant="outline"
									onClick={onCancel}
									disabled={isSaving}
									className="min-h-11 flex-1 touch-manipulation text-base"
								>
									Cancelar
								</Button>
								<Button
									type="submit"
									disabled={
										isSaving ||
										(!isDonationPoint && hasPhotoIssues) ||
										needsHumanVerification ||
										isVerifyingHuman
									}
									className="min-h-11 flex-[2] touch-manipulation text-base"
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
						</form>

						{compact && (
							<div
								aria-hidden="true"
								className="h-(--mobile-drawer-bottom-clearance) shrink-0"
							/>
						)}
						</>
					)}
				</div>
			</div>
			</DrawerContent>
		</Drawer>
	);
}
