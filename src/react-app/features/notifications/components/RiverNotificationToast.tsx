import { useCallback, useEffect, useRef, useState } from "react";
import IconClose from "~icons/material-symbols/close-rounded";
import IconNotificationsActive from "~icons/material-symbols/notifications-active-rounded";
import IconWarning from "~icons/material-symbols/warning-rounded";
import {
	HYDROMETRY_CIRCLE_LAYER_ID,
	HYDROMETRY_LAYER_ID,
} from "@/features/hydrometry/hydrometry.layers";
import { useHydrometrySnapshot } from "@/features/hydrometry/use-hydrometry-snapshot";
import { useMapStore } from "@/features/map/map.store";
import { useMarkers } from "@/features/markers/use-markers";
import { cn } from "@/lib/utils";
import { selectMarkerOnMap } from "../notification-navigation";
import { useNotificationsStore } from "../notifications.store";

const AUTO_DISMISS_MS = 12_000;

interface DocumentWithAriaNotify extends Document {
	ariaNotify?: (message: string, options?: { priority?: "normal" | "high" }) => void;
}

function supportsNativePopover(): boolean {
	return (
		typeof HTMLElement !== "undefined" &&
		Object.hasOwn(HTMLElement.prototype, "popover")
	);
}

export function RiverNotificationToast() {
	const notice = useNotificationsStore((state) => state.inAppNotice);
	const setInAppNotice = useNotificationsStore((state) => state.setInAppNotice);
	const dismissMarkerFollowUpNotice = useNotificationsStore(
		(state) => state.dismissMarkerFollowUpNotice,
	);
	const { data: snapshot } = useHydrometrySnapshot();
	const { data: markers } = useMarkers();

	const toastRef = useRef<HTMLDivElement | null>(null);
	const previousFocusRef = useRef<HTMLElement | null>(null);
	const [isPaused, setIsPaused] = useState(false);

	const isUrgent =
		notice?.type === "hydrometry-reading" &&
		(notice.floodStatus === "alert" || notice.floodStatus === "evacuation");
	const nativePopover = supportsNativePopover();

	const closeToast = useCallback(() => {
		const hadFocusInside =
			toastRef.current !== null &&
			document.activeElement instanceof Node &&
			toastRef.current.contains(document.activeElement);
		setInAppNotice(null);
		if (hadFocusInside && previousFocusRef.current?.isConnected) {
			previousFocusRef.current.focus();
		}
		previousFocusRef.current = null;
	}, [setInAppNotice]);

	const dismiss = useCallback(() => {
		if (notice?.type === "marker-follow-up") {
			dismissMarkerFollowUpNotice(notice.markerId);
		}
		closeToast();
	}, [closeToast, dismissMarkerFollowUpNotice, notice]);

	const handleOpenTarget = useCallback(() => {
		if (!notice) {
			return;
		}
		if (notice.type === "marker-follow-up") {
			selectMarkerOnMap(markers ?? [], notice.markerId);
			closeToast();
			return;
		}
		const station = snapshot?.stations.find(
			(entry) => entry.id === notice.stationId,
		);
		if (station) {
			useMapStore.getState().setSelectedFeature({
				layerId: HYDROMETRY_LAYER_ID,
				mapLayerId: HYDROMETRY_CIRCLE_LAYER_ID,
				lngLat: [station.coordinates[0], station.coordinates[1]],
				properties: { stationId: station.id },
				featureId: station.id,
			});
		}
		closeToast();
	}, [closeToast, markers, notice, snapshot?.stations]);

	useEffect(() => {
		const el = toastRef.current;
		if (!notice || !el) {
			return;
		}
		if (nativePopover && typeof el.showPopover === "function") {
			try {
				el.showPopover();
			} catch {
				// Ignore if already open.
			}
		}
		const doc = document as DocumentWithAriaNotify;
		if (typeof doc.ariaNotify === "function") {
			doc.ariaNotify(`${notice.title}. ${notice.body}. Acciones disponibles.`, {
				priority: isUrgent ? "high" : "normal",
			});
		}
		return () => {
			if (nativePopover && typeof el.hidePopover === "function") {
				try {
					el.hidePopover();
				} catch {
					// Ignore if already closed.
				}
			}
		};
	}, [isUrgent, nativePopover, notice]);

	useEffect(() => {
		if (!notice || isUrgent || isPaused) {
			return;
		}
		const timer = window.setTimeout(() => {
			dismiss();
		}, AUTO_DISMISS_MS);
		return () => window.clearTimeout(timer);
	}, [dismiss, isPaused, isUrgent, notice]);

	const Icon = isUrgent ? IconWarning : IconNotificationsActive;
	const announcement = notice ? `${notice.title}. ${notice.body}` : "";

	return (
		<div
			role="region"
			aria-label="Notificaciones del río y tus reportes"
			data-testid="river-notification-region"
		>
			<div
				className="sr-only"
				aria-live={isUrgent ? "assertive" : "polite"}
				aria-atomic="true"
			>
				{announcement}
			</div>
			{notice && (
				<div
					ref={toastRef}
					data-testid="river-notification-toast"
					{...(nativePopover ? { popover: "manual" as const } : {})}
					onMouseEnter={() => setIsPaused(true)}
					onMouseLeave={() => setIsPaused(false)}
					onFocusCapture={() => {
						if (
							document.activeElement instanceof HTMLElement &&
							!toastRef.current?.contains(document.activeElement)
						) {
							return;
						}
						if (!previousFocusRef.current) {
							previousFocusRef.current =
								document.activeElement instanceof HTMLElement
									? document.activeElement
									: null;
						}
						setIsPaused(true);
					}}
					onBlurCapture={(event) => {
						const nextTarget = event.relatedTarget as Node | null;
						if (!toastRef.current?.contains(nextTarget)) {
							setIsPaused(false);
						}
					}}
					className={cn(
						"fixed top-[max(4.25rem,calc(env(safe-area-inset-top,0px)+3.5rem))] left-1/2 z-[75] m-0 flex w-[min(24rem,calc(100vw-1.5rem))] -translate-x-1/2 items-start gap-2 rounded-2xl border p-2 shadow-lg backdrop-blur-md transition-opacity motion-reduce:transition-none sm:top-[max(0.75rem,env(safe-area-inset-top,0px))]",
						isUrgent
							? "border-amber-600/60 bg-amber-50/95 text-amber-950 dark:border-amber-400/60 dark:bg-amber-950/95 dark:text-amber-50"
							: "border-border bg-popover/95 text-popover-foreground",
					)}
				>
					<button
						type="button"
						onClick={handleOpenTarget}
						className="flex min-h-11 min-w-0 flex-1 touch-manipulation items-start gap-2.5 rounded-xl p-1.5 text-left transition-colors hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 active:bg-foreground/10"
					>
						<span
							className={cn(
								"mt-0.5 shrink-0 rounded-xl p-1.5",
								isUrgent
									? "bg-amber-500/25 text-amber-900 dark:text-amber-100"
									: "bg-primary/15 text-primary",
							)}
						>
							<Icon className="size-5" aria-hidden="true" />
						</span>
						<span className="min-w-0 flex-1">
							<span className="block text-sm font-semibold leading-snug">
								{notice.title}
							</span>
							<span className="mt-0.5 block text-xs leading-snug opacity-85">
								{notice.body}
							</span>
						</span>
					</button>
					<button
						type="button"
						aria-label="Cerrar notificación"
						onClick={dismiss}
						className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-xl text-current/70 transition-colors hover:bg-foreground/10 hover:text-current focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
					>
						<IconClose className="size-5" aria-hidden="true" />
					</button>
				</div>
			)}
		</div>
	);
}
