import { Marker } from "maplibre-gl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import IconAddLocation from "~icons/material-symbols/add-location-rounded";
import IconClose from "~icons/material-symbols/close-rounded";
import { Button } from "@/components/ui/button";
import { useMapLayerVisibilityStore, useMapStore } from "@/features/map";
import {
	CLORINDA_DEFAULT_ZOOM,
	CLORINDA_MAX_ZOOM,
} from "@/features/map/map.config";
import {
	createMarkersLayerDefinition,
	MARKERS_CIRCLE_LAYER_ID,
	MARKERS_LAYER_ID,
	markersToFeatureCollection,
} from "@/features/markers/markers.layers";
import {
	buildMarkerIconFragment,
	registerMarkerIconImages,
} from "@/features/markers/marker-icon-images";
import { getMarkerTypeMeta } from "@/features/markers/marker-types";
import {
	CaptchaRequiredError,
	useCreateMarker,
	useDeleteMarker,
	useHumanVerification,
	useMarkers,
	useMoveMarker,
	useRespondMarkerFollowUp,
	useSubmitMarkerResolution,
} from "@/features/markers/use-markers";
import {
	useNotificationsActions,
	useNotificationsStore,
} from "@/features/notifications";
import { usePWAInstallStore } from "@/features/pwa/use-pwa-install";
import {
	getCurrentUserMarkerPosition,
	UserLocationError,
} from "@/features/markers/user-location";
import {
	MarkerCreateSheet,
	type MarkerCreateSubmission,
} from "@/features/markers/components/MarkerCreateSheet";
import { MarkerDetailDrawer } from "@/features/markers/components/MarkerDetailDrawer";
import { useMarkerPlacementStore } from "@/features/markers/marker-placement.store";
import { useIsCompactViewport } from "@/lib/use-media-query";
import type {
	MarkerPosition,
	MarkerResponse,
} from "../../../../shared/markers";

const MARKER_CREATION_ZOOM = 16;
const DRAFT_MARKER_ID = "__marker-draft__";
const EPOCH_ISO = "1970-01-01T00:00:00.000Z";

export function MarkersMapOverlay() {
	const { data: markers } = useMarkers();
	const createMutation = useCreateMarker();
	const humanVerificationMutation = useHumanVerification();
	const [needsHumanVerification, setNeedsHumanVerification] = useState(false);
	const [humanVerificationError, setHumanVerificationError] = useState<
		string | null
	>(null);
	const [turnstileAttempt, setTurnstileAttempt] = useState(0);
	const [moderationNotice, setModerationNotice] = useState<string | null>(null);
	const [saveAttemptNotice, setSaveAttemptNotice] = useState<{
		id: number;
		message: string;
	} | null>(null);
	const [dismissedPlacementToastKey, setDismissedPlacementToastKey] = useState<
		string | null
	>(null);
	const saveAttemptNoticeIdRef = useRef(0);
	const pendingSaveRef = useRef<MarkerCreateSubmission | null>(null);
	const moveMutation = useMoveMarker();
	const deleteMutation = useDeleteMarker();
	const resolutionMutation = useSubmitMarkerResolution();
	const followUpMutation = useRespondMarkerFollowUp();
	const [followUpFeedback, setFollowUpFeedback] = useState<{
		markerId: string;
		message: string;
	} | null>(null);
	const pushSupported = useNotificationsStore((state) => state.pushSupported);
	const pushServerEnabled = useNotificationsStore(
		(state) => state.pushServerEnabled,
	);
	const pushPermission = useNotificationsStore((state) => state.permission);
	const isPushSubscribed = useNotificationsStore((state) => state.isSubscribed);
	const isSyncingPush = useNotificationsStore((state) => state.isSyncingPush);
	const notificationsEnabled = useNotificationsStore((state) => state.enabled);
	const markerFollowUpsEnabled = useNotificationsStore(
		(state) => state.markerFollowUpsEnabled,
	);
	const isIOS = usePWAInstallStore((state) => state.isIOS);
	const installed = usePWAInstallStore((state) => state.installed);
	const { enableDevicePush } = useNotificationsActions();
	const showPushFollowUpOptIn =
		notificationsEnabled &&
		markerFollowUpsEnabled &&
		pushSupported &&
		pushServerEnabled &&
		pushPermission === "default" &&
		!isPushSubscribed &&
		!(isIOS && !installed);
	const [needsResolutionVerification, setNeedsResolutionVerification] =
		useState(false);
	const [resolutionVerificationError, setResolutionVerificationError] =
		useState<string | null>(null);
	const [resolutionTurnstileAttempt, setResolutionTurnstileAttempt] =
		useState(0);
	const pendingResolutionRef = useRef<{ id: string; photo: File } | null>(null);
	const isCompact = useIsCompactViewport();
	const isPlacing = useMarkerPlacementStore((state) => state.isPlacing);
	const draft = useMarkerPlacementStore((state) => state.draft);
	const isLocatingUserLocation = useMarkerPlacementStore(
		(state) => state.isLocatingUserLocation,
	);
	const locationError = useMarkerPlacementStore(
		(state) => state.locationError,
	);
	const locateNonce = useMarkerPlacementStore((state) => state.locateNonce);
	const selectDraftType = useMarkerPlacementStore(
		(state) => state.selectDraftType,
	);
	const backToTypePicker = useMarkerPlacementStore(
		(state) => state.backToTypePicker,
	);
	const setDraftPosition = useMarkerPlacementStore(
		(state) => state.setDraftPosition,
	);
	const clearDraft = useMarkerPlacementStore((state) => state.clearDraft);
	const setLocatingUserLocation = useMarkerPlacementStore(
		(state) => state.setLocatingUserLocation,
	);
	const setLocationError = useMarkerPlacementStore(
		(state) => state.setLocationError,
	);
	const togglePlacing = useMarkerPlacementStore((state) => state.togglePlacing);
	const markerTypeVisibility = useMapLayerVisibilityStore(
		(state) => state.markerTypes,
	);
	const setMarkerTypeVisible = useMapLayerVisibilityStore(
		(state) => state.setMarkerTypeVisible,
	);

	const map = useMapStore((state) => state.map);
	const selectedFeature = useMapStore((state) => state.selectedFeature);
	const registerLayer = useMapStore((state) => state.registerLayer);
	const unregisterLayer = useMapStore((state) => state.unregisterLayer);
	const updateGeoJsonData = useMapStore((state) => state.updateGeoJsonData);
	const setSelectedFeature = useMapStore((state) => state.setSelectedFeature);
	const setMapClickInterceptor = useMapStore(
		(state) => state.setMapClickInterceptor,
	);

	const mapRef = useRef(map);
	const placementAttemptRef = useRef(0);

	useEffect(() => {
		mapRef.current = map;
	}, [map]);

	const flyToPosition = useCallback((position: MarkerPosition) => {
		const mapInstance = mapRef.current;
		if (!mapInstance || typeof mapInstance.flyTo !== "function") {
			return;
		}
		const currentZoom =
			typeof mapInstance.getZoom === "function"
				? mapInstance.getZoom()
				: CLORINDA_DEFAULT_ZOOM;
		mapInstance.flyTo({
			center: [position.lng, position.lat],
			zoom: Math.min(
				CLORINDA_MAX_ZOOM,
				Math.max(currentZoom, MARKER_CREATION_ZOOM),
			),
			duration: 600,
		});
	}, []);

	const list = useMemo(() => markers ?? [], [markers]);

	const displayedMarkers = useMemo<MarkerResponse[]>(() => {
		if (!draft?.position) {
			return list;
		}
		return [
			...list,
			{
				id: DRAFT_MARKER_ID,
				type: draft.type,
				status: "active",
				moderationStatus: "approved",
				description: null,
				contactPhone: null,
				donationCategories: [],
				lng: draft.position.lng,
				lat: draft.position.lat,
				createdAt: EPOCH_ISO,
				updatedAt: EPOCH_ISO,
				images: [],
				isOwner: true,
				followUpPending: false,
				followUpMuted: false,
				lastConfirmedActiveAt: null,
			},
		];
	}, [draft, list]);

	useEffect(() => {
		registerLayer(createMarkersLayerDefinition([]));
		return () => unregisterLayer(MARKERS_LAYER_ID);
	}, [registerLayer, unregisterLayer]);

	useEffect(() => {
		if (
			!map ||
			typeof map.addImage !== "function" ||
			typeof map.hasImage !== "function"
		) {
			return;
		}
		const registerIcons = () => {
			void registerMarkerIconImages(map);
		};
		registerIcons();
		if (typeof map.on === "function" && typeof map.off === "function") {
			map.on("style.load", registerIcons);
			return () => {
				map.off("style.load", registerIcons);
			};
		}
	}, [map]);

	useEffect(() => {
		updateGeoJsonData(
			MARKERS_LAYER_ID,
			markersToFeatureCollection(
				displayedMarkers,
				(marker) =>
					marker.id === DRAFT_MARKER_ID ||
					markerTypeVisibility[marker.type],
			),
		);
	}, [displayedMarkers, markerTypeVisibility, updateGeoJsonData]);

	useEffect(() => {
		if (!moderationNotice) {
			return;
		}
		const timer = setTimeout(() => setModerationNotice(null), 12_000);
		return () => clearTimeout(timer);
	}, [moderationNotice]);

	useEffect(() => {
		if (!saveAttemptNotice) {
			return;
		}
		const timer = setTimeout(() => setSaveAttemptNotice(null), 6_000);
		return () => clearTimeout(timer);
	}, [saveAttemptNotice]);

	useEffect(() => {
		if (!isPlacing) {
			return;
		}
		setMapClickInterceptor(([lng, lat]) => {
			setDraftPosition({ lng, lat }, "map");
		});
		return () => {
			setMapClickInterceptor(null);
		};
	}, [isPlacing, setDraftPosition, setMapClickInterceptor]);

	const draftType = draft?.type ?? null;
	const hasDraftPosition = draft?.position != null;
	const placementToastContent =
		!isPlacing || !draftType
			? null
			: isLocatingUserLocation
				? {
						key: `locating:${locateNonce}`,
						message: "Obteniendo tu ubicación…",
						tone: "status" as const,
					}
				: locationError
					? {
							key: `error:${locateNonce}:${locationError}`,
							message: locationError,
							tone: "alert" as const,
						}
					: hasDraftPosition
						? {
								key: `ready:${locateNonce}`,
								message: "Ubicación lista · tocá el mapa para mover el punto",
								tone: "status" as const,
							}
						: {
								key: `place:${locateNonce}`,
								message: "Tocá el mapa para ubicar el punto",
								tone: "status" as const,
							};
	const placementToastKey = placementToastContent?.key ?? null;
	const activePlacementToast =
		placementToastContent &&
		placementToastContent.key !== dismissedPlacementToastKey
			? placementToastContent
			: null;

	useEffect(() => {
		if (!placementToastKey || placementToastKey.startsWith("locating:")) {
			return;
		}
		const timer = setTimeout(() => {
			setDismissedPlacementToastKey(placementToastKey);
		}, 10_000);
		return () => clearTimeout(timer);
	}, [placementToastKey]);

	useEffect(() => {
		if (!isPlacing || !draftType || hasDraftPosition) {
			return;
		}
		const attempt = ++placementAttemptRef.current;

		setLocatingUserLocation(true);
		setLocationError(null);
		getCurrentUserMarkerPosition()
			.then((position) => {
				if (placementAttemptRef.current !== attempt) {
					return;
				}
				setLocatingUserLocation(false);
				setDraftPosition(position, "gps");
				flyToPosition(position);
			})
			.catch((error: unknown) => {
				if (placementAttemptRef.current !== attempt) {
					return;
				}
				setLocatingUserLocation(false);
				setLocationError(
					error instanceof UserLocationError
						? error.message
						: "No se pudo obtener tu ubicación. Tocá el mapa para ubicar el marcador.",
				);
			});

		return () => {
			placementAttemptRef.current += 1;
			setLocatingUserLocation(false);
		};
	}, [
		draftType,
		flyToPosition,
		hasDraftPosition,
		isPlacing,
		locateNonce,
		setDraftPosition,
		setLocatingUserLocation,
		setLocationError,
	]);

	const handleSave = useCallback(
		(
			submission: MarkerCreateSubmission,
			options: { humanVerified?: boolean } = {},
		) => {
			if (!draft?.type) {
				return;
			}
			if (!draft.position) {
				saveAttemptNoticeIdRef.current += 1;
				setSaveAttemptNotice({
					id: saveAttemptNoticeIdRef.current,
					message: locationError ?? "Tocá el mapa para ubicar el punto",
				});
				return;
			}
			const position = draft.position;
			const description = submission.description.trim();
			pendingSaveRef.current = submission;
			createMutation.mutate(
				{
					lng: position.lng,
					lat: position.lat,
					type: draft.type,
					description: description ? description : undefined,
					contactPhone: submission.contactPhone,
					donationCategories: submission.donationCategories,
					photos: submission.photos,
					humanVerified: options.humanVerified,
				},
				{
					onSuccess: (created) => {
						pendingSaveRef.current = null;
						setSaveAttemptNotice(null);
						setNeedsHumanVerification(false);
						setHumanVerificationError(null);
						setTurnstileAttempt(0);
						clearDraft();
						setMarkerTypeVisible(created.type, true);
						if (created.moderationStatus === "pending") {
							setModerationNotice(
								"Tu reporte con fotos está en verificación. Va a aparecer en el mapa apenas lo aprobemos.",
							);
							return;
						}
						setSelectedFeature({
							layerId: MARKERS_LAYER_ID,
							mapLayerId: MARKERS_CIRCLE_LAYER_ID,
							lngLat: [created.lng, created.lat],
							properties: { markerId: created.id },
							featureId: created.id,
						});
					},
					onError: (error) => {
						if (error instanceof CaptchaRequiredError) {
							setNeedsHumanVerification(true);
							setHumanVerificationError(null);
						}
					},
				},
			);
		},
		[
			clearDraft,
			createMutation,
			draft,
			locationError,
			setMarkerTypeVisible,
			setSelectedFeature,
		],
	);

	const handleHumanToken = useCallback(
		(token: string) => {
			const pending = pendingSaveRef.current;
			humanVerificationMutation.mutate(token, {
				onSuccess: () => {
					setNeedsHumanVerification(false);
					setHumanVerificationError(null);
					setTurnstileAttempt(0);
					if (pending) {
						handleSave(pending, {
							humanVerified: true,
						});
					}
				},
				onError: (error) => {
					setHumanVerificationError(
						error instanceof Error
							? error.message
							: "No pudimos verificar que sos una persona. Probá de nuevo.",
					);
					setTurnstileAttempt((attempt) => attempt + 1);
				},
			});
		},
		[handleSave, humanVerificationMutation],
	);

	const handleCancelPlacing = useCallback(() => {
		pendingSaveRef.current = null;
		setSaveAttemptNotice(null);
		setNeedsHumanVerification(false);
		setHumanVerificationError(null);
		setTurnstileAttempt(0);
		clearDraft();
	}, [clearDraft]);

	const handleSelectType = useCallback(
		(type: Parameters<typeof selectDraftType>[0]) => {
			setSaveAttemptNotice(null);
			selectDraftType(type);
		},
		[selectDraftType],
	);

	const handleBackToTypePicker = useCallback(() => {
		setSaveAttemptNotice(null);
		backToTypePicker();
	}, [backToTypePicker]);

	const selectedMarker: MarkerResponse | null = useMemo(() => {
		if (selectedFeature?.layerId !== MARKERS_LAYER_ID) {
			return null;
		}
		const id = selectedFeature.properties.markerId;
		return list.find((marker) => marker.id === id) ?? null;
	}, [list, selectedFeature]);

	const selectedId = selectedMarker?.id ?? null;
	const selectedStatus = selectedMarker?.status ?? null;
	const selectedLng = selectedMarker?.lng;
	const selectedLat = selectedMarker?.lat;
	const selectedMeta = selectedMarker
		? getMarkerTypeMeta(selectedMarker.type)
		: null;
	const selectedVisible = selectedMarker
		? markerTypeVisibility[selectedMarker.type]
		: false;

	useEffect(() => {
		if (selectedFeature?.layerId !== MARKERS_LAYER_ID) {
			return;
		}
		const selectedIdInFeature = selectedFeature.properties.markerId;
		const marker = list.find((entry) => entry.id === selectedIdInFeature);
		if (marker && !markerTypeVisibility[marker.type]) {
			setSelectedFeature(null);
		}
	}, [list, markerTypeVisibility, selectedFeature, setSelectedFeature]);

	useEffect(() => {
		if (
			!map ||
			!selectedId ||
			!selectedVisible ||
			selectedStatus !== "active" ||
			!selectedMeta ||
			selectedLng === undefined ||
			selectedLat === undefined
		) {
			return;
		}
		const element = document.createElement("div");
		element.style.cssText =
			`width:44px;height:44px;border-radius:9999px;` +
			`background:${selectedMeta.colorHex};border:3px solid #ffffff;` +
			`box-shadow:0 4px 14px rgba(0,0,0,0.35);display:flex;` +
			`align-items:center;justify-content:center;cursor:grab;`;
		element.innerHTML = buildMarkerIconFragment(selectedMeta.iconSvgRaw, 24);
		const handle = new Marker({
			draggable: true,
			element,
			anchor: "center",
		})
			.setLngLat([selectedLng, selectedLat])
			.addTo(map);
		handle.on("dragend", () => {
			const { lng, lat } = handle.getLngLat();
			moveMutation.mutate({ id: selectedId, position: { lng, lat } });
		});
		return () => {
			handle.remove();
		};
	}, [
		map,
		selectedId,
		selectedStatus,
		selectedLng,
		selectedLat,
		selectedMeta,
		selectedVisible,
		moveMutation,
	]);

	const handleSubmitResolution = useCallback(
		(id: string, photo: File) => {
			pendingResolutionRef.current = { id, photo };
			resolutionMutation.mutate(
				{ id, photo },
				{
					onSuccess: () => {
						pendingResolutionRef.current = null;
						setNeedsResolutionVerification(false);
						setResolutionVerificationError(null);
						setResolutionTurnstileAttempt(0);
					},
					onError: (error) => {
						if (error instanceof CaptchaRequiredError) {
							setNeedsResolutionVerification(true);
							setResolutionVerificationError(null);
						}
					},
				},
			);
		},
		[resolutionMutation],
	);

	const handleResolutionHumanToken = useCallback(
		(token: string) => {
			const pending = pendingResolutionRef.current;
			humanVerificationMutation.mutate(token, {
				onSuccess: () => {
					setNeedsResolutionVerification(false);
					setResolutionVerificationError(null);
					setResolutionTurnstileAttempt(0);
					if (pending) {
						handleSubmitResolution(pending.id, pending.photo);
					}
				},
				onError: (error) => {
					setResolutionVerificationError(
						error instanceof Error
							? error.message
							: "No pudimos verificar que sos una persona. Probá de nuevo.",
					);
					setResolutionTurnstileAttempt((attempt) => attempt + 1);
				},
			});
		},
		[handleSubmitResolution, humanVerificationMutation],
	);

	const handleResolutionFlowReset = useCallback(() => {
		pendingResolutionRef.current = null;
		setNeedsResolutionVerification(false);
		setResolutionVerificationError(null);
		setResolutionTurnstileAttempt(0);
		resolutionMutation.reset();
	}, [resolutionMutation]);

	const handleRespondFollowUp = useCallback(
		(id: string, action: "still_active" | "mute") => {
			setFollowUpFeedback(null);
			followUpMutation.mutate(
				{ id, action },
				{
					onSuccess: () => {
						setFollowUpFeedback({
							markerId: id,
							message:
								action === "mute"
									? "Listo, no te vamos a volver a consultar por este punto."
									: "Gracias por confirmar. Te volvemos a consultar más adelante.",
						});
					},
				},
			);
		},
		[followUpMutation],
	);

	const handleClose = useCallback(() => {
		setFollowUpFeedback(null);
		followUpMutation.reset();
		setSelectedFeature(null);
	}, [followUpMutation, setSelectedFeature]);

	const hasSaveAttemptNotice = Boolean(saveAttemptNotice && !hasDraftPosition);
	const hasTopNotices =
		hasSaveAttemptNotice ||
		Boolean(moderationNotice) ||
		activePlacementToast !== null;

	return (
		<>
			{hasTopNotices && (
				<div className="pointer-events-none absolute inset-x-3 top-3 z-[60] flex flex-col items-center gap-2">
					{hasSaveAttemptNotice && saveAttemptNotice && (
						<div
							role="alert"
							data-testid="marker-save-attempt-notice"
							className="max-w-md rounded-2xl border border-border bg-popover/95 px-4 py-2.5 text-center text-sm font-medium text-foreground shadow-xl"
						>
							{saveAttemptNotice.message}
						</div>
					)}
					{activePlacementToast && (
						<div
							role={activePlacementToast.tone}
							data-testid="marker-placement-toast"
							className="max-w-md rounded-2xl border border-border bg-popover/95 px-4 py-2.5 text-center text-sm font-medium text-foreground shadow-xl"
						>
							{activePlacementToast.message}
						</div>
					)}
					{moderationNotice && (
						<div
							role="status"
							className="pointer-events-auto flex w-full max-w-md items-start gap-2 rounded-2xl border border-border bg-popover p-3 text-sm text-popover-foreground shadow-xl"
						>
							<p className="min-w-0 flex-1">{moderationNotice}</p>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								aria-label="Cerrar aviso"
								onClick={() => setModerationNotice(null)}
								className="size-9 shrink-0 touch-manipulation rounded-lg"
							>
								<IconClose className="size-4" aria-hidden="true" />
							</Button>
						</div>
					)}
				</div>
			)}
			{!isCompact && !isPlacing && (
				<div className="absolute bottom-4 left-4 z-20">
					<Button
						type="button"
						aria-pressed={isPlacing}
						onClick={togglePlacing}
						className="min-h-11 touch-manipulation"
					>
						<IconAddLocation className="size-5" aria-hidden="true" />
						Agregar punto
					</Button>
				</div>
			)}
			<MarkerCreateSheet
				isPlacing={isPlacing}
				draft={draft}
				isSaving={createMutation.isPending}
				saveError={
					createMutation.isError &&
					!(createMutation.error instanceof CaptchaRequiredError)
						? createMutation.error.message
						: null
				}
				needsHumanVerification={needsHumanVerification}
				isVerifyingHuman={humanVerificationMutation.isPending}
				humanVerificationError={humanVerificationError}
				turnstileAttempt={turnstileAttempt}
				compact={isCompact}
				onSelectType={handleSelectType}
				onBackToTypePicker={handleBackToTypePicker}
				onCancel={handleCancelPlacing}
				onSave={(submission) => handleSave(submission)}
				onHumanToken={handleHumanToken}
				onHumanVerificationFailure={() => setHumanVerificationError(null)}
			/>
			<MarkerDetailDrawer
				marker={selectedMarker}
				onClose={handleClose}
				onDelete={(id) => deleteMutation.mutate(id)}
				isDeleting={deleteMutation.isPending}
				onSubmitResolution={handleSubmitResolution}
				isSubmittingResolution={resolutionMutation.isPending}
				resolutionError={
					resolutionMutation.isError &&
					!(resolutionMutation.error instanceof CaptchaRequiredError)
						? resolutionMutation.error.message
						: null
				}
				needsResolutionVerification={needsResolutionVerification}
				isVerifyingResolution={humanVerificationMutation.isPending}
				resolutionVerificationError={resolutionVerificationError}
				resolutionTurnstileAttempt={resolutionTurnstileAttempt}
				onResolutionHumanToken={handleResolutionHumanToken}
				onResolutionHumanVerificationFailure={() =>
					setResolutionVerificationError(null)
				}
				onResolutionFlowReset={handleResolutionFlowReset}
				onRespondFollowUp={handleRespondFollowUp}
				isRespondingFollowUp={followUpMutation.isPending}
				followUpError={
					followUpMutation.isError && followUpMutation.error
						? followUpMutation.error.message
						: null
				}
				followUpFeedback={
					followUpFeedback !== null &&
					selectedMarker !== null &&
					followUpFeedback.markerId === selectedMarker.id
						? followUpFeedback.message
						: null
				}
				showPushFollowUpOptIn={showPushFollowUpOptIn}
				isEnablingPush={isSyncingPush}
				onEnablePush={() => {
					void enableDevicePush();
				}}
				compact={isCompact}
			/>
		</>
	);
}
