import IconDelete from "~icons/material-symbols/delete-rounded";
import IconDoNotDisturbOn from "~icons/material-symbols/do-not-disturb-on-rounded";
import IconDownload from "~icons/material-symbols/download-for-offline-rounded";
import IconLayers from "~icons/material-symbols/layers-rounded";
import IconMonitoring from "~icons/material-symbols/monitoring-rounded";
import IconNightShelter from "~icons/material-symbols/night-shelter-rounded";
import IconWaterPump from "~icons/material-symbols/water-pump-rounded";
import {
	type ComponentType,
	type SVGProps,
	useEffect,
	useRef,
	useState,
} from "react";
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
import { DEFAULT_MAP_CONFIG } from "@/features/map/map.config";
import { downloadClorindaTilesOffline } from "@/features/map/pmtiles-protocol";
import {
	clearPmtilesCache,
	getPmtilesCacheStats,
	type PmtilesCacheStats,
} from "@/features/map/pmtiles-tile-cache";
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

type OfflineDownloadState =
	| { kind: "idle" }
	| { kind: "downloading"; processed: number; total: number; failed: number }
	| { kind: "done"; downloaded: number; failed: number }
	| { kind: "cancelled" }
	| { kind: "error"; message: string };

function formatCacheSize(bytes: number | null): string | null {
	if (bytes === null) {
		return null;
	}
	if (bytes < 1024 * 1024) {
		return `${Math.max(1, Math.round(bytes / 1024))} KB`;
	}
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function OfflineMapSection({ pmtilesUrl }: { pmtilesUrl: string | null }) {
	const [stats, setStats] = useState<PmtilesCacheStats | null>(null);
	const [download, setDownload] = useState<OfflineDownloadState>({
		kind: "idle",
	});
	const abortRef = useRef<AbortController | null>(null);

	const refreshStats = async () => {
		if (!pmtilesUrl) {
			return;
		}
		setStats(await getPmtilesCacheStats(pmtilesUrl));
	};

	useEffect(() => {
		if (!pmtilesUrl) {
			return;
		}
		let cancelled = false;
		void getPmtilesCacheStats(pmtilesUrl).then((result) => {
			if (!cancelled) {
				setStats(result);
			}
		});
		return () => {
			cancelled = true;
			abortRef.current?.abort();
			abortRef.current = null;
		};
	}, [pmtilesUrl]);

	const handleDownload = async () => {
		if (!pmtilesUrl || download.kind === "downloading") {
			return;
		}
		const controller = new AbortController();
		abortRef.current = controller;
		setDownload({ kind: "downloading", processed: 0, total: 0, failed: 0 });
		try {
			const result = await downloadClorindaTilesOffline(pmtilesUrl, {
				signal: controller.signal,
				onProgress: (progress) =>
					setDownload({
						kind: "downloading",
						processed: progress.processed,
						total: progress.total,
						failed: progress.failed,
					}),
			});
			setDownload({
				kind: "done",
				downloaded: result.downloaded,
				failed: result.failed,
			});
			await refreshStats();
		} catch (error) {
			if (
				controller.signal.aborted ||
				(error instanceof Error && error.name === "AbortError")
			) {
				setDownload({ kind: "cancelled" });
			} else {
				setDownload({
					kind: "error",
					message:
						"No se pudo descargar el mapa. Probá de nuevo con buena señal o Wi-Fi.",
				});
			}
		} finally {
			if (abortRef.current === controller) {
				abortRef.current = null;
			}
		}
	};

	const handleClear = async () => {
		if (!pmtilesUrl) {
			return;
		}
		await clearPmtilesCache(pmtilesUrl);
		setStats(await getPmtilesCacheStats(pmtilesUrl));
		setDownload({ kind: "idle" });
	};

	const isDownloading = download.kind === "downloading";
	const savedLabel =
		stats && stats.entries > 0
			? `Guardado en este dispositivo: ${stats.entries} tiles${
					formatCacheSize(stats.bytes)
						? ` · ${formatCacheSize(stats.bytes)}`
						: ""
				}`
			: null;
	const progressPercent =
		download.kind === "downloading" && download.total > 0
			? Math.round((download.processed / download.total) * 100)
			: 0;

	return (
		<div className="mt-3 shrink-0 px-2 pb-1">
			<p className="text-sm font-semibold text-foreground">
				Mapa sin conexión
			</p>
			<p className="mt-1 text-xs text-muted-foreground">
				Descargá el mapa de Clorinda (~6 MB) para usarlo sin señal. Lo
				que ya navegaste queda guardado automáticamente.
			</p>
			{savedLabel && (
				<p className="mt-1.5 text-xs text-muted-foreground">{savedLabel}</p>
			)}
			{isDownloading && (
				<div className="mt-2">
					<div
						role="progressbar"
						aria-label="Descargando mapa sin conexión"
						aria-valuemin={0}
						aria-valuemax={download.total}
						aria-valuenow={download.processed}
						className="h-2 overflow-hidden rounded-full bg-muted"
					>
						<div
							className="h-full bg-primary transition-[width]"
							style={{ width: `${progressPercent}%` }}
						/>
					</div>
					<p className="mt-1 text-xs text-muted-foreground">
						{download.processed}/{download.total} tiles…
					</p>
				</div>
			)}
			{download.kind === "done" && (
				<p role="status" className="mt-1.5 text-xs text-foreground">
					{download.failed > 0
						? `Mapa guardado con ${download.failed} tiles fallidos; podés reintentar.`
						: "Mapa guardado: ya podés usarlo sin conexión."}
				</p>
			)}
			{download.kind === "cancelled" && (
				<p role="status" className="mt-1.5 text-xs text-muted-foreground">
					Descarga cancelada.
				</p>
			)}
			{download.kind === "error" && (
				<p role="alert" className="mt-1.5 text-xs text-destructive">
					{download.message}
				</p>
			)}
			<div className="mt-2 flex gap-2">
				{isDownloading ? (
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => abortRef.current?.abort()}
						className="min-h-11 flex-1 rounded-xl text-sm"
					>
						Cancelar descarga
					</Button>
				) : (
					<Button
						type="button"
						size="sm"
						disabled={!pmtilesUrl}
						onClick={handleDownload}
						className="min-h-11 flex-1 gap-1.5 rounded-xl text-sm"
					>
						<IconDownload className="size-4" aria-hidden="true" />
						Descargar mapa
					</Button>
				)}
				{stats !== null && stats.entries > 0 && !isDownloading && (
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={!pmtilesUrl}
						onClick={handleClear}
						aria-label="Borrar copia sin conexión"
						className="min-h-11 gap-1.5 rounded-xl text-sm text-destructive hover:text-destructive"
					>
						<IconDelete className="size-4" aria-hidden="true" />
						Borrar
					</Button>
				)}
			</div>
		</div>
	);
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
	const evacuationCenters = useMapLayerVisibilityStore(
		(state) => state.evacuationCenters,
	);
	const roadClosures = useMapLayerVisibilityStore(
		(state) => state.roadClosures,
	);
	const setPumpingStationsVisible = useMapLayerVisibilityStore(
		(state) => state.setPumpingStationsVisible,
	);
	const setEvacuationCentersVisible = useMapLayerVisibilityStore(
		(state) => state.setEvacuationCentersVisible,
	);
	const setRoadClosuresVisible = useMapLayerVisibilityStore(
		(state) => state.setRoadClosuresVisible,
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
		{
			id: "map-layer-evacuation-centers",
			label: "Centros de evacuados",
			icon: IconNightShelter,
			checked: evacuationCenters,
			onCheckedChange: setEvacuationCentersVisible,
		},
		{
			id: "map-layer-road-closures",
			label: "Cortes de circulación",
			icon: IconDoNotDisturbOn,
			checked: roadClosures,
			onCheckedChange: setRoadClosuresVisible,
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
				<div className="flex max-h-[min(34rem,82dvh)] flex-col p-2">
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
					<OfflineMapSection pmtilesUrl={DEFAULT_MAP_CONFIG.pmtilesUrl} />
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
