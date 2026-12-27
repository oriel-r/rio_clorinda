import IconClose from "~icons/material-symbols/close-rounded";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import {
	formatRoadClosureDateTime,
	ROAD_CLOSURE_STATE_META,
} from "@/features/road-closures/road-closure-status";
import { cn } from "@/lib/utils";
import type {
	RoadClosureResponse,
	RoadClosureState,
} from "../../../../shared/road-closures";

export interface RoadClosureDrawerProps {
	closure: RoadClosureResponse | null;
	state: RoadClosureState | null;
	onClose: () => void;
	compact?: boolean;
}

export function RoadClosureDrawer({
	closure,
	state,
	onClose,
	compact = false,
}: RoadClosureDrawerProps) {
	const meta = state ? ROAD_CLOSURE_STATE_META[state] : null;
	const StateIcon = meta?.icon;
	const description = closure?.description?.trim() ? closure.description : null;

	return (
		<Drawer
			open={closure !== null && meta !== null}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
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
				{closure && meta && StateIcon && (
					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
						<DrawerHeader className="flex flex-row items-start gap-3 p-0 text-left">
							<span
								className="flex size-10 shrink-0 items-center justify-center rounded-full text-white"
								style={{ backgroundColor: meta.colorHex }}
								aria-hidden="true"
							>
								<StateIcon className="size-6" aria-hidden="true" />
							</span>
							<div className="min-w-0 flex-1">
								<span
									className={cn(
										"inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
										meta.badgeClass,
									)}
								>
									{meta.fullLabel}
								</span>
								<DrawerTitle className="mt-1.5 text-base font-semibold leading-snug text-foreground">
									{closure.title}
								</DrawerTitle>
								<DrawerDescription className="sr-only">
									Información sobre el corte de circulación.
								</DrawerDescription>
							</div>
							<DrawerClose
								render={
									<Button
										type="button"
										variant="ghost"
										size="icon"
										aria-label="Cerrar corte de circulación"
										className="size-10 shrink-0 touch-manipulation rounded-xl"
									/>
								}
							>
								<IconClose className="size-5" aria-hidden="true" />
							</DrawerClose>
						</DrawerHeader>

						<dl className="mt-4 grid grid-cols-2 gap-3 rounded-2xl bg-surface-tint p-3 text-sm">
							<div>
								<dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
									Inicio
								</dt>
								<dd className="mt-0.5 font-medium text-foreground">
									{closure.startsAt
										? formatRoadClosureDateTime(closure.startsAt)
										: "Vigente"}
								</dd>
							</div>
							<div>
								<dt className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
									Reapertura
								</dt>
								<dd className="mt-0.5 font-medium text-foreground">
									{closure.endsAt
										? formatRoadClosureDateTime(closure.endsAt)
										: "Hasta nuevo aviso"}
								</dd>
							</div>
						</dl>

						{description && (
							<p
								data-testid="road-closure-description"
								className="mt-3 text-sm leading-relaxed text-foreground"
							>
								{description}
							</p>
						)}

						<p className="mt-3 text-xs text-muted-foreground">
							Actualizado el {formatRoadClosureDateTime(closure.updatedAt)}
						</p>
					</div>
				)}
			</DrawerContent>
		</Drawer>
	);
}
