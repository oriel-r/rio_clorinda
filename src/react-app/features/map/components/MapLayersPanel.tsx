import IconLayers from "~icons/material-symbols/layers-rounded";
import IconMonitoring from "~icons/material-symbols/monitoring-rounded";
import IconWaterPump from "~icons/material-symbols/water-pump-rounded";
import type { ComponentType, SVGProps } from "react";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@/components/ui/tabs";
import { useMapLayerVisibilityStore } from "@/features/map/layer-visibility.store";
import { MARKER_TYPE_META } from "@/features/markers/marker-types";
import {
	MARKER_TYPES,
	type MarkerType,
} from "../../../../shared/markers";

type MapIcon = ComponentType<SVGProps<SVGSVGElement>>;

interface IndicatorLayerToggle {
	id: string;
	label: string;
	icon: MapIcon;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}

interface LayerRowProps {
	id: string;
	label: string;
	icon: MapIcon;
	colorHex?: string;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}

function LayerRow({
	id,
	label,
	icon: Icon,
	colorHex,
	checked,
	onCheckedChange,
}: LayerRowProps) {
	return (
		<div className="flex min-h-11 items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-muted/70">
			<span
				className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70"
				style={colorHex ? { color: colorHex } : undefined}
				aria-hidden="true"
			>
				<Icon className="size-5" aria-hidden="true" />
			</span>
			<span
				id={`${id}-label`}
				className="min-w-0 flex-1 text-sm font-medium text-foreground"
			>
				{label}
			</span>
			<Switch
				id={id}
				aria-labelledby={`${id}-label`}
				checked={checked}
				onCheckedChange={onCheckedChange}
			/>
		</div>
	);
}

function hiddenLayersLabel(count: number) {
	return `${count} oculta${count === 1 ? "" : "s"}`;
}

function LayersIcon() {
	return <IconLayers className="size-5" aria-hidden="true" />;
}

export function MapLayersPanel() {
	const hydrometryStations = useMapLayerVisibilityStore(
		(state) => state.hydrometryStations,
	);
	const pumpingStations = useMapLayerVisibilityStore(
		(state) => state.pumpingStations,
	);
	const setPumpingStationsVisible = useMapLayerVisibilityStore(
		(state) => state.setPumpingStationsVisible,
	);
	const markerTypes = useMapLayerVisibilityStore(
		(state) => state.markerTypes,
	);
	const setHydrometryVisible = useMapLayerVisibilityStore(
		(state) => state.setHydrometryVisible,
	);
	const setMarkerTypeVisible = useMapLayerVisibilityStore(
		(state) => state.setMarkerTypeVisible,
	);
	const resetLayerVisibility = useMapLayerVisibilityStore(
		(state) => state.resetLayerVisibility,
	);

	const indicatorToggles: IndicatorLayerToggle[] = [
		{
			id: "map-layer-hydrometry-stations",
			label: "Estaciones hidrométricas",
			icon: IconMonitoring,
			checked: hydrometryStations,
			onCheckedChange: setHydrometryVisible,
		},
		{
			id: "map-layer-pumping-stations",
			label: "Estaciones de bombeo",
			icon: IconWaterPump,
			checked: pumpingStations,
			onCheckedChange: setPumpingStationsVisible,
		},
	];

	const hiddenMarkerCount = MARKER_TYPES.filter(
		(type) => !markerTypes[type],
	).length;
	const hiddenIndicatorCount = indicatorToggles.filter(
		(toggle) => !toggle.checked,
	).length;
	const hiddenCount = hiddenMarkerCount + hiddenIndicatorCount;
	const hasHiddenLayers = hiddenCount > 0;

	return (
		<Popover>
			<PopoverTrigger
				render={
					<Button
						type="button"
						variant="ghost"
						className="relative h-11 min-h-11 gap-1.5 rounded-2xl border border-border bg-background/85 px-3 text-sm font-medium text-foreground shadow-md backdrop-blur-md hover:bg-muted/90 active:scale-95"
						aria-label={
							hasHiddenLayers
								? `Capas (${hiddenLayersLabel(hiddenCount)})`
								: "Capas"
						}
					>
						<LayersIcon />
						<span>Capas</span>
						{hasHiddenLayers && (
							<span
								className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary ring-2 ring-background"
								aria-hidden="true"
							/>
						)}
					</Button>
				}
			/>
			<PopoverContent side="bottom" align="end" sideOffset={8}>
				<div className="flex max-h-[min(26rem,70dvh)] flex-col p-2">
					<PopoverTitle className="px-2 pt-1 pb-2 text-sm font-semibold text-foreground">
						Capas del mapa
					</PopoverTitle>
					<Tabs defaultValue="points" className="min-h-0">
						<TabsList activateOnFocus className="grid w-full grid-cols-2">
							<TabsTrigger
								value="points"
								aria-label={
									hiddenMarkerCount > 0
										? `Puntos (${hiddenLayersLabel(hiddenMarkerCount)})`
										: undefined
								}
							>
								Puntos
								{hiddenMarkerCount > 0 && (
									<span
										className="size-2 shrink-0 rounded-full bg-primary"
										aria-hidden="true"
									/>
								)}
							</TabsTrigger>
							<TabsTrigger
								value="indicators"
								aria-label={
									hiddenIndicatorCount > 0
										? `Indicadores (${hiddenLayersLabel(hiddenIndicatorCount)})`
										: undefined
								}
							>
								Indicadores
								{hiddenIndicatorCount > 0 && (
									<span
										className="size-2 shrink-0 rounded-full bg-primary"
										aria-hidden="true"
									/>
								)}
							</TabsTrigger>
						</TabsList>
						<TabsContent
							value="points"
							className="min-h-0 overflow-y-auto overscroll-contain pt-1.5"
						>
							{MARKER_TYPES.map((type: MarkerType) => {
								const meta = MARKER_TYPE_META[type];
								return (
									<LayerRow
										key={type}
										id={`map-layer-marker-${type}`}
										label={meta.label}
										icon={meta.icon}
										colorHex={meta.colorHex}
										checked={markerTypes[type]}
										onCheckedChange={(checked) =>
											setMarkerTypeVisible(type, checked)
										}
									/>
								);
							})}
						</TabsContent>
						<TabsContent
							value="indicators"
							className="min-h-0 overflow-y-auto overscroll-contain pt-1.5"
						>
							{indicatorToggles.map((toggle) => (
								<LayerRow
									key={toggle.id}
									id={toggle.id}
									label={toggle.label}
									icon={toggle.icon}
									checked={toggle.checked}
									onCheckedChange={toggle.onCheckedChange}
								/>
							))}
						</TabsContent>
					</Tabs>
					{hasHiddenLayers && (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={resetLayerVisibility}
							className="mt-2 min-h-11 w-full shrink-0 rounded-xl text-sm text-primary hover:bg-muted hover:text-primary"
						>
							Restablecer
						</Button>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
