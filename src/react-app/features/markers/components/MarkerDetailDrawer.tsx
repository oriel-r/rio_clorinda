import { useEffect, useRef, useState } from "react";
import IconCheckCircle from "~icons/material-symbols/check-circle-rounded";
import IconClose from "~icons/material-symbols/close-rounded";
import IconDelete from "~icons/material-symbols/delete-rounded";
import IconNotificationsActive from "~icons/material-symbols/notifications-active-rounded";
import IconPhoneInTalk from "~icons/material-symbols/phone-in-talk-rounded";
import IconPhotoCamera from "~icons/material-symbols/photo-camera-rounded";
import IconPhotoLibrary from "~icons/material-symbols/photo-library";
import IconSchedule from "~icons/material-symbols/schedule-rounded";
import IconWhatsApp from "~icons/simple-icons/whatsapp";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { DirectionsButton } from "@/features/map/components/DirectionsButton";
import { TurnstileWidget } from "@/features/markers/components/TurnstileWidget";
import {
	ImageProcessingError,
	processImageFile,
} from "@/features/media/process-image";
import { cn } from "@/lib/utils";
import {
	getDonationCategoryLabel,
	getMarkerTypeMeta,
} from "@/features/markers/marker-types";
import {
	buildMarkerPhoneLinks,
	isDonationMarkerType,
	type MarkerFollowUpAction,
	type MarkerResponse,
} from "../../../../shared/markers";

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "").trim();

type ResolutionPhotoStatus = "processing" | "ready" | "error";

interface ResolutionPhotoDraft {
	id: string;
	file: File | null;
	previewUrl: string;
	status: ResolutionPhotoStatus;
	error: string | null;
}

export interface MarkerDetailDrawerProps {
	marker: MarkerResponse | null;
	onClose: () => void;
	onDelete: (id: string) => void;
	isDeleting?: boolean;
	onSubmitResolution?: (id: string, photo: File) => void;
	isSubmittingResolution?: boolean;
	resolutionError?: string | null;
	needsResolutionVerification?: boolean;
	isVerifyingResolution?: boolean;
	resolutionVerificationError?: string | null;
	resolutionTurnstileAttempt?: number;
	onResolutionHumanToken?: (token: string) => void;
	onResolutionHumanVerificationFailure?: () => void;
	onResolutionFlowReset?: () => void;
	onRespondFollowUp?: (id: string, action: MarkerFollowUpAction) => void;
	isRespondingFollowUp?: boolean;
	followUpError?: string | null;
	followUpFeedback?: string | null;
	showPushFollowUpOptIn?: boolean;
	isEnablingPush?: boolean;
	onEnablePush?: () => void;
	compact?: boolean;
}

function formatMarkerDate(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	return date.toLocaleString("es-AR", {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	});
}

export function MarkerDetailDrawer({
	marker,
	onClose,
	onDelete,
	isDeleting = false,
	onSubmitResolution,
	isSubmittingResolution = false,
	resolutionError = null,
	needsResolutionVerification = false,
	isVerifyingResolution = false,
	resolutionVerificationError = null,
	resolutionTurnstileAttempt = 0,
	onResolutionHumanToken,
	onResolutionHumanVerificationFailure,
	onResolutionFlowReset,
	onRespondFollowUp,
	isRespondingFollowUp = false,
	followUpError = null,
	followUpFeedback = null,
	showPushFollowUpOptIn = false,
	isEnablingPush = false,
	onEnablePush,
	compact = false,
}: MarkerDetailDrawerProps) {
	const [confirming, setConfirming] = useState(false);
	const [resolving, setResolving] = useState(false);
	const [resolutionPhoto, setResolutionPhoto] =
		useState<ResolutionPhotoDraft | null>(null);
	const [activeIndex, setActiveIndex] = useState(0);
	const cameraInputRef = useRef<HTMLInputElement>(null);
	const galleryInputRef = useRef<HTMLInputElement>(null);
	const photoAttemptRef = useRef(0);

	const previewUrl = resolutionPhoto?.previewUrl ?? null;
	useEffect(() => {
		if (!previewUrl) {
			return;
		}
		return () => {
			URL.revokeObjectURL(previewUrl);
		};
	}, [previewUrl]);

	const clearResolutionPhoto = () => {
		photoAttemptRef.current += 1;
		setResolutionPhoto(null);
	};

	const [prevMarkerId, setPrevMarkerId] = useState(marker?.id ?? null);
	const [prevMarkerStatus, setPrevMarkerStatus] = useState(
		marker?.status ?? null,
	);
	if (
		prevMarkerId !== (marker?.id ?? null) ||
		prevMarkerStatus !== (marker?.status ?? null)
	) {
		const idChanged = prevMarkerId !== (marker?.id ?? null);
		setPrevMarkerId(marker?.id ?? null);
		setPrevMarkerStatus(marker?.status ?? null);
		if (idChanged) {
			setActiveIndex(0);
		}
		if (idChanged || marker?.status !== "active") {
			setConfirming(false);
			setResolving(false);
			setResolutionPhoto(null);
		}
	}

	const close = () => {
		setConfirming(false);
		setResolving(false);
		clearResolutionPhoto();
		onResolutionFlowReset?.();
		onClose();
	};

	const handleResolutionPhotoFile = async (file: File | undefined) => {
		if (!file) {
			return;
		}
		const attempt = ++photoAttemptRef.current;
		const draftId = crypto.randomUUID();
		const nextPreviewUrl = URL.createObjectURL(file);
		setResolutionPhoto({
			id: draftId,
			file: null,
			previewUrl: nextPreviewUrl,
			status: "processing",
			error: null,
		});
		try {
			const processed = await processImageFile(file);
			if (photoAttemptRef.current !== attempt) {
				return;
			}
			setResolutionPhoto((current) =>
				current?.id === draftId
					? { ...current, file: processed, status: "ready", error: null }
					: current,
			);
		} catch (cause) {
			if (photoAttemptRef.current !== attempt) {
				return;
			}
			setResolutionPhoto((current) =>
				current?.id === draftId
					? {
							...current,
							status: "error",
							error:
								cause instanceof ImageProcessingError
									? cause.message
									: "No se pudo procesar la imagen. Probá con otra foto.",
						}
					: current,
			);
		}
	};

	const meta = marker ? getMarkerTypeMeta(marker.type) : null;
	const Icon = meta?.icon;
	const description = marker?.description?.trim() ? marker.description : null;
	const donationCategories = marker?.donationCategories ?? [];
	const phoneLinks = buildMarkerPhoneLinks(marker?.contactPhone ?? null);
	const isHazard = meta?.group === "hazard";
	const isDonation = marker ? isDonationMarkerType(marker.type) : false;
	const showFollowUpCard =
		Boolean(marker?.followUpPending) &&
		marker?.status === "active" &&
		(isHazard || isDonation);
	const showPushOptInCard =
		showPushFollowUpOptIn &&
		Boolean(marker?.isOwner) &&
		marker?.status === "active" &&
		!marker?.followUpPending &&
		!marker?.followUpMuted;
	const canSubmitResolution =
		Boolean(onSubmitResolution) && isHazard && marker?.status === "active";
	const canDelete = marker?.status === "active";
	const imageCount = marker?.images.length ?? 0;
	const photoActionsDisabled =
		isSubmittingResolution || isVerifyingResolution || needsResolutionVerification;
	const canSendResolution =
		resolutionPhoto?.status === "ready" &&
		resolutionPhoto.file !== null &&
		!isSubmittingResolution &&
		!isVerifyingResolution &&
		!needsResolutionVerification;

	const handleCarouselScroll = (event: React.UIEvent<HTMLUListElement>) => {
		const list = event.currentTarget;
		if (list.clientWidth === 0) {
			return;
		}
		const index = Math.min(
			imageCount - 1,
			Math.max(0, Math.round(list.scrollLeft / list.clientWidth)),
		);
		setActiveIndex(index);
	};

	const closeButton = (
		<DrawerClose
			render={
				<Button
					type="button"
					variant="ghost"
					size="icon"
					aria-label="Cerrar detalle del punto"
					className={cn(
						"size-10 shrink-0 touch-manipulation rounded-xl",
						imageCount > 0 &&
							"absolute top-2 right-2 z-10 rounded-full bg-background/90 shadow-sm backdrop-blur-sm",
					)}
				/>
			}
		>
			<IconClose className="size-5" aria-hidden="true" />
		</DrawerClose>
	);

	const trashButton = marker && meta && canDelete && (
		<Button
			type="button"
			variant="ghost"
			size="icon-lg"
			aria-label="Eliminar"
			aria-expanded={confirming}
			disabled={isDeleting || isSubmittingResolution || resolving}
			onClick={() => setConfirming(true)}
			className={cn(
				"min-h-11 min-w-11 touch-manipulation rounded-full text-destructive hover:bg-destructive/10 hover:text-destructive",
				imageCount > 0 &&
					"absolute top-2 right-14 z-10 bg-background/90 shadow-sm backdrop-blur-sm",
			)}
		>
			<IconDelete className="size-5" aria-hidden="true" />
		</Button>
	);

	return (
		<Drawer
			open={marker !== null}
			onOpenChange={(open) => {
				if (!open) {
					close();
				}
			}}
			swipeDirection={compact ? "down" : "right"}
			showSwipeHandle={compact}
			modal={true}
		>
			<DrawerContent
				className={cn(
					"flex flex-col gap-0",
					compact
						? "max-w-none"
						: "bg-background/95 shadow-[-4px_0_24px_rgba(0,0,0,0.08)] backdrop-blur-md sm:max-w-md",
				)}
			>
				{marker && meta && Icon && (
					<>
						<DrawerHeader className="sr-only">
							<DrawerTitle>{meta.label}</DrawerTitle>
							<DrawerDescription>
								Arrastrá el punto en el mapa para moverlo.
							</DrawerDescription>
						</DrawerHeader>
						{imageCount > 0 ? (
							<div className="relative shrink-0">
								{trashButton}
								{closeButton}
								<ul
									data-testid="marker-images"
									aria-label="Fotos del marcador"
									onScroll={handleCarouselScroll}
									className="flex snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
								>
									{marker.images.map((image, index) => (
										<li
											key={image.id}
											className="aspect-[4/3] w-full shrink-0 snap-center"
										>
											<a
												href={image.url}
												target="_blank"
												rel="noreferrer"
												className="block h-full w-full touch-manipulation focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
											>
												<img
													src={image.url}
													alt={`Foto del marcador: ${meta.label}`}
													loading={index === 0 ? "eager" : "lazy"}
													decoding="async"
													className="h-full w-full object-cover"
												/>
											</a>
										</li>
									))}
								</ul>
								{imageCount > 1 && (
									<>
										<div
											aria-hidden="true"
											className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5"
										>
											{marker.images.map((image, index) => (
												<span
													key={image.id}
													className={cn(
														"size-1.5 rounded-full bg-white shadow-sm transition-all",
														index === activeIndex
															? "w-4 bg-white"
															: "bg-white/50",
													)}
												/>
											))}
										</div>
										<span
											aria-hidden="true"
											className="absolute right-2 bottom-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white tabular-nums"
										>
											{activeIndex + 1}/{imageCount}
										</span>
									</>
								)}
							</div>
						) : null}
						<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
							<div className="flex flex-wrap items-center gap-2">
								<span
									className={cn(
										"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold",
										meta.badgeClass,
									)}
								>
									<Icon className="size-3.5 shrink-0" aria-hidden="true" />
									{meta.label}
								</span>
								{meta.groupLabel && (
									<span className="inline-flex items-center rounded-full bg-surface-tint px-2.5 py-1 text-xs font-medium text-muted-foreground">
										{meta.groupLabel}
									</span>
								)}
								{marker.status === "pending_review" && (
									<span className="inline-flex items-center gap-1 rounded-full border border-amber-600/40 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-950 dark:border-amber-400/40 dark:bg-amber-500/20 dark:text-amber-100">
										<IconSchedule
											className="size-3.5 shrink-0"
											aria-hidden="true"
										/>
										En revisión
									</span>
								)}
								{marker.status === "resolved" && (
									<span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100">
										<IconCheckCircle
											className="size-3.5 shrink-0"
											aria-hidden="true"
										/>
										Solucionado
									</span>
								)}
								{imageCount === 0 && (
									<div className="ml-auto flex shrink-0 items-center gap-1">
										{trashButton}
										{closeButton}
									</div>
								)}
							</div>
							{donationCategories.length > 0 && (
								<div
									data-testid="marker-donation-categories"
									className="mt-3"
								>
									<p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
										Qué se recibe
									</p>
									<ul className="mt-1.5 flex flex-wrap gap-1.5">
										{donationCategories.map((category) => (
											<li
												key={category}
												className="inline-flex items-center rounded-full border border-emerald-600/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-950 dark:border-emerald-400/40 dark:bg-emerald-500/20 dark:text-emerald-100"
											>
												{getDonationCategoryLabel(category)}
											</li>
										))}
									</ul>
								</div>
							)}
							{description && (
								<p data-testid="marker-description" className="mt-3 text-sm">
									{description}
								</p>
							)}
							{phoneLinks && (
								<div
									data-testid="marker-contact-phone"
									className="mt-3 rounded-2xl bg-surface-tint p-3"
								>
									<p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
										Teléfono de contacto
									</p>
									<p className="mt-0.5 text-base font-bold text-foreground tabular-nums">
										{phoneLinks.display}
									</p>
									<div className="mt-2 grid grid-cols-2 gap-2">
										<a
											href={phoneLinks.telHref}
											aria-label={`Llamar al ${phoneLinks.display}`}
											className="inline-flex min-h-11 touch-manipulation items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 active:bg-primary/80 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
										>
											<IconPhoneInTalk
												className="size-5 shrink-0"
												aria-hidden="true"
											/>
											Llamar
										</a>
										<a
											href={phoneLinks.whatsappHref}
											target="_blank"
											rel="noreferrer noopener"
											aria-label={`Escribir por WhatsApp al ${phoneLinks.display}`}
											className="inline-flex min-h-11 touch-manipulation items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 active:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
										>
											<IconWhatsApp
												className="size-5 shrink-0"
												aria-hidden="true"
											/>
											WhatsApp
										</a>
									</div>
								</div>
							)}
							<p className="mt-2 text-xs text-muted-foreground">
								Agregado el {formatMarkerDate(marker.createdAt)}
								{marker.lastConfirmedActiveAt
									? ` · Confirmado activo el ${formatMarkerDate(marker.lastConfirmedActiveAt)}`
									: ""}
							</p>
							{followUpFeedback && (
								<p
									role="status"
									data-testid="marker-follow-up-feedback"
									className="mt-2 rounded-xl border border-emerald-600/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-100"
								>
									{followUpFeedback}
								</p>
							)}
							{showFollowUpCard && !confirming && !resolving && (
								<div
									data-testid="marker-follow-up-card"
									className="mt-3 space-y-2.5 rounded-2xl border border-primary/30 bg-primary/5 p-3"
								>
									<p className="text-sm font-semibold text-foreground">
										{isDonation
											? "¿Sigue activo este punto de donaciones?"
											: "¿Ya se solucionó este punto?"}
									</p>
									{followUpError && (
										<p role="alert" className="text-xs text-destructive">
											{followUpError}
										</p>
									)}
									<div className="grid grid-cols-2 gap-2">
										{isDonation ? (
											<>
												<Button
													type="button"
													size="sm"
													disabled={isRespondingFollowUp}
													onClick={() =>
														onRespondFollowUp?.(marker.id, "still_active")
													}
													className="min-h-11 touch-manipulation"
												>
													Sí, sigue activo
												</Button>
												<Button
													type="button"
													size="sm"
													variant="outline"
													disabled={isRespondingFollowUp}
													onClick={() => setConfirming(true)}
													className="min-h-11 touch-manipulation"
												>
													Ya no recibe
												</Button>
											</>
										) : (
											<>
												<Button
													type="button"
													size="sm"
													disabled={isRespondingFollowUp}
													onClick={() => {
														setResolving(true);
														onResolutionFlowReset?.();
													}}
													className="min-h-11 touch-manipulation"
												>
													Sí, se solucionó
												</Button>
												<Button
													type="button"
													size="sm"
													variant="outline"
													disabled={isRespondingFollowUp}
													onClick={() =>
														onRespondFollowUp?.(marker.id, "still_active")
													}
													className="min-h-11 touch-manipulation"
												>
													Sigue igual
												</Button>
											</>
										)}
									</div>
									<button
										type="button"
										disabled={isRespondingFollowUp}
										onClick={() => onRespondFollowUp?.(marker.id, "mute")}
										className="inline-flex min-h-10 w-full touch-manipulation items-center justify-center rounded-xl text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50"
									>
										No volver a preguntar
									</button>
								</div>
							)}
							{showPushOptInCard && !confirming && !resolving && (
								<div
									data-testid="marker-push-opt-in"
									className="mt-3 flex items-center gap-2.5 rounded-2xl bg-surface-tint p-3"
								>
									<IconNotificationsActive
										className="size-5 shrink-0 text-primary"
										aria-hidden="true"
									/>
									<p className="min-w-0 flex-1 text-xs text-muted-foreground">
										¿Querés recibir un aviso cuando toque revisar este punto?
									</p>
									<Button
										type="button"
										size="sm"
										variant="outline"
										disabled={isEnablingPush}
										onClick={() => onEnablePush?.()}
										className="min-h-10 shrink-0 touch-manipulation px-3"
									>
										Activar avisos
									</Button>
								</div>
							)}
							<dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
								<dt className="text-muted-foreground">Latitud</dt>
								<dd data-testid="marker-lat">{marker.lat.toFixed(6)}</dd>
								<dt className="text-muted-foreground">Longitud</dt>
								<dd data-testid="marker-lng">{marker.lng.toFixed(6)}</dd>
							</dl>
						</div>
						<div className="shrink-0 p-4 pt-3">
							{confirming ? (
								<div className="flex flex-wrap items-center gap-2">
									<p className="w-full text-sm font-medium">
										¿Eliminar este punto?
									</p>
									<Button
										variant="destructive"
										disabled={isDeleting}
										onClick={() => {
											onDelete(marker.id);
											close();
										}}
										className="min-h-11 flex-1 touch-manipulation"
									>
										Confirmar eliminación
									</Button>
									<Button
										variant="outline"
										onClick={() => setConfirming(false)}
										className="min-h-11 flex-1 touch-manipulation"
									>
										Cancelar
									</Button>
								</div>
							) : resolving && canSubmitResolution ? (
								<div className="flex flex-col gap-3">
									<p className="text-sm font-medium">
										Subí una foto para confirmar que se solucionó. El punto quedará en revisión.
									</p>
									<input
										ref={cameraInputRef}
										type="file"
										accept="image/*"
										capture="environment"
										disabled={photoActionsDisabled}
										className="sr-only"
										tabIndex={-1}
										aria-hidden="true"
										onChange={(event) => {
											const file = event.target.files?.[0];
											event.target.value = "";
											void handleResolutionPhotoFile(file);
										}}
									/>
									<input
										ref={galleryInputRef}
										type="file"
										accept="image/*"
										disabled={photoActionsDisabled}
										className="sr-only"
										tabIndex={-1}
										aria-hidden="true"
										onChange={(event) => {
											const file = event.target.files?.[0];
											event.target.value = "";
											void handleResolutionPhotoFile(file);
										}}
									/>
									{resolutionPhoto ? (
										<div className="flex items-center gap-3">
											<div className="relative shrink-0">
												<img
													src={resolutionPhoto.previewUrl}
													alt="Foto de solución"
													className={cn(
														"size-16 rounded-xl object-cover",
														resolutionPhoto.status === "error" &&
															"ring-2 ring-destructive",
													)}
												/>
												<Button
													type="button"
													variant="outline"
													size="icon"
													aria-label="Quitar foto"
													disabled={photoActionsDisabled}
													onClick={clearResolutionPhoto}
													className="absolute -top-1.5 -right-1.5 size-6 touch-manipulation rounded-full bg-background/95 shadow-sm after:absolute after:-inset-2.5 after:rounded-full"
												>
													<IconClose className="size-3.5" aria-hidden="true" />
												</Button>
											</div>
											<div className="min-w-0 flex-1 text-xs">
												{resolutionPhoto.status === "processing" && (
													<p role="status" className="text-muted-foreground">
														Procesando…
													</p>
												)}
												{resolutionPhoto.status === "ready" && (
													<p className="text-muted-foreground">
														Foto lista para enviar.
													</p>
												)}
												{resolutionPhoto.status === "error" &&
													resolutionPhoto.error && (
														<p role="alert" className="text-destructive">
															{resolutionPhoto.error}
														</p>
													)}
											</div>
										</div>
									) : (
										<div className="grid grid-cols-2 gap-2">
											<Button
												type="button"
												onClick={() => cameraInputRef.current?.click()}
												disabled={photoActionsDisabled}
												className="min-h-11 touch-manipulation gap-1.5"
											>
												<IconPhotoCamera
													className="size-5 shrink-0"
													aria-hidden="true"
												/>
												Tomar foto
											</Button>
											<Button
												type="button"
												variant="outline"
												onClick={() => galleryInputRef.current?.click()}
												disabled={photoActionsDisabled}
												className="min-h-11 touch-manipulation gap-1.5"
											>
												<IconPhotoLibrary
													className="size-5 shrink-0"
													aria-hidden="true"
												/>
												Elegir de la galería
											</Button>
										</div>
									)}
									{needsResolutionVerification && (
										<div>
											<p className="text-sm text-muted-foreground">
												Verificá que sos una persona para continuar.
											</p>
											<div className="mt-2">
												<TurnstileWidget
													siteKey={TURNSTILE_SITE_KEY}
													attemptKey={resolutionTurnstileAttempt}
													onToken={(token) => onResolutionHumanToken?.(token)}
													onFailure={() =>
														onResolutionHumanVerificationFailure?.()
													}
												/>
											</div>
											{isVerifyingResolution && (
												<p
													role="status"
													className="mt-1 text-xs text-muted-foreground"
												>
													Verificando…
												</p>
											)}
											{resolutionVerificationError && (
												<p role="alert" className="mt-1 text-sm text-destructive">
													{resolutionVerificationError}
												</p>
											)}
										</div>
									)}
									{resolutionError && (
										<p role="alert" className="text-sm text-destructive">
											{resolutionError}
										</p>
									)}
									<div className="flex gap-2">
										<Button
											type="button"
											variant="outline"
											disabled={isSubmittingResolution}
											onClick={() => {
												setResolving(false);
												clearResolutionPhoto();
												onResolutionFlowReset?.();
											}}
											className="min-h-11 flex-1 touch-manipulation"
										>
											Cancelar
										</Button>
										<Button
											type="button"
											disabled={!canSendResolution}
											onClick={() => {
												if (resolutionPhoto?.file) {
													onSubmitResolution?.(marker.id, resolutionPhoto.file);
												}
											}}
											className="min-h-11 flex-[2] touch-manipulation"
										>
											<IconCheckCircle
												className="size-5 shrink-0"
												aria-hidden="true"
											/>
											{isVerifyingResolution
												? "Verificando…"
												: isSubmittingResolution
													? "Enviando…"
													: needsResolutionVerification
														? "Verificá para continuar"
														: "Enviar a revisión"}
										</Button>
									</div>
								</div>
							) : (
								<div className="flex flex-col gap-2">
									<DirectionsButton
										destination={{ lat: marker.lat, lng: marker.lng }}
										destinationLabel={meta.label}
									/>
									{canSubmitResolution && (
										<Button
											type="button"
											variant="outline"
											onClick={() => {
												setResolving(true);
												onResolutionFlowReset?.();
											}}
											className="min-h-11 w-full touch-manipulation gap-2"
										>
											<IconCheckCircle
												className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400"
												aria-hidden="true"
											/>
											Marcar como solucionado
										</Button>
									)}
									{isHazard && marker.status === "pending_review" && (
										<div
											role="status"
											className="flex items-center gap-2 rounded-xl border border-amber-600/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-100"
										>
											<IconSchedule
												className="size-4 shrink-0"
												aria-hidden="true"
											/>
											<span>Se envió una foto de solución · En revisión</span>
										</div>
									)}
								</div>
							)}
						</div>
					</>
				)}
			</DrawerContent>
		</Drawer>
	);
}
