import { vi } from "vitest";

interface GeoJsonFeatureLike {
	type: "Feature";
	id?: string | number;
	geometry: {
		type: string;
		coordinates: unknown;
	};
	properties?: Record<string, unknown> | null;
}

interface GeoJsonFeatureCollectionLike {
	type: "FeatureCollection";
	features: GeoJsonFeatureLike[];
}

interface StoredSourceEntry {
	id: string;
	type: string;
	data?: GeoJsonFeatureCollectionLike;
	setData: (data: GeoJsonFeatureCollectionLike) => void;
}

interface StoredLayerEntry {
	id: string;
	type?: string;
	source?: string;
	[key: string]: unknown;
}

export interface MockMapInitRecord {
	center?: [number, number];
	zoom?: number;
	minZoom?: number;
	maxZoom?: number;
	maxBounds?: [[number, number], [number, number]];
}

type EventListenerFn = (payload: unknown) => void;

interface MockLngLatBounds {
	getWest: () => number;
	getSouth: () => number;
	getEast: () => number;
	getNorth: () => number;
	getSouthWest: () => { lng: number; lat: number };
	getNorthEast: () => { lng: number; lat: number };
	toArray: () => [[number, number], [number, number]];
	contains: (lngLat: [number, number] | { lng: number; lat: number }) => boolean;
}

export const DEFAULT_VIEWPORT = { width: 1280, height: 720 };
let currentViewport = { ...DEFAULT_VIEWPORT };

export function getMockViewportSize(): { width: number; height: number } {
	return { ...currentViewport };
}

export function setMockViewportSize(width: number, height: number): void {
	currentViewport = { width, height };
}

function computeBoundsForCenterZoom(
	center: [number, number],
	zoom: number,
	width: number,
	height: number,
): [[number, number], [number, number]] {
	const safeWidth = Math.max(width, 1);
	const safeHeight = Math.max(height, 1);
	const worldPx = 512 * Math.pow(2, zoom);
	const lngSpan = (safeWidth / worldPx) * 360;
	const latRad = (center[1] * Math.PI) / 180;
	const latScale = Math.cos(latRad) || 1;
	const latSpan = (safeHeight / worldPx) * 360 * latScale;
	return [
		[center[0] - lngSpan / 2, center[1] - latSpan / 2],
		[center[0] + lngSpan / 2, center[1] + latSpan / 2],
	];
}

export const activeMapInstances: MockMapLibreInstance[] = [];

export interface MockMapCanvas {
	style: { cursor: string };
	width: number;
	height: number;
	readonly clientWidth: number;
	readonly clientHeight: number;
	getBoundingClientRect: () => DOMRect;
}

export class MockMapLibreInstance {
	readonly initOptions: MockMapInitRecord;
	private readonly container: HTMLElement;
	private readonly canvas: MockMapCanvas;
	private currentStyle: Record<string, unknown>;
	private center: [number, number];
	private zoom: number;
	private bearing: number;
	private explicitBounds: [[number, number], [number, number]] | null = null;
	private readonly sources = new Map<string, StoredSourceEntry>();
	private readonly layers = new Map<string, StoredLayerEntry>();
	private readonly markers = new Set<MockMarker>();
	private readonly globalListeners = new Map<string, Set<EventListenerFn>>();
	private readonly layerListeners = new Map<
		string,
		Map<string, Set<EventListenerFn>>
	>();
	private removed = false;

	constructor(options: {
		container: HTMLElement;
		style?: Record<string, unknown>;
		center?: [number, number];
		zoom?: number;
		minZoom?: number;
		maxZoom?: number;
		maxBounds?: [[number, number], [number, number]];
	}) {
		this.container = options.container;
		this.currentStyle = options.style ?? { version: 8, sources: {}, layers: [] };
		this.center = options.center ? [...options.center] : [-57.7185, -25.2848];
		this.zoom = options.zoom ?? 13.5;
		this.bearing = 0;
		this.initOptions = {
			center: options.center,
			zoom: options.zoom,
			minZoom: options.minZoom,
			maxZoom: options.maxZoom,
			maxBounds: options.maxBounds,
		};
		this.canvas = {
			style: { cursor: "" },
			width: currentViewport.width,
			height: currentViewport.height,
			get clientWidth() {
				return currentViewport.width;
			},
			get clientHeight() {
				return currentViewport.height;
			},
			getBoundingClientRect: () =>
				({
					x: 0,
					y: 0,
					top: 0,
					left: 0,
					bottom: currentViewport.height,
					right: currentViewport.width,
					width: currentViewport.width,
					height: currentViewport.height,
					toJSON: () => ({}),
				}) as DOMRect,
		};

		activeMapInstances.push(this);

		queueMicrotask(() => {
			if (!this.removed) {
				this.emit("style.load", {});
				this.emit("load", {});
			}
		});
	}

	addControl(): void {}

	getContainer(): HTMLElement {
		return this.container;
	}

	getCanvas(): MockMapCanvas {
		return this.canvas;
	}

	getStyle(): Record<string, unknown> {
		return this.currentStyle;
	}

	setStyle(style: Record<string, unknown>): void {
		this.currentStyle = style;
		this.layers.clear();
		this.sources.clear();
		queueMicrotask(() => {
			if (!this.removed) {
				this.emit("style.load", {});
			}
		});
	}

	getZoom(): number {
		return this.zoom;
	}

	getBearing(): number {
		return this.bearing;
	}

	getCenter(): { lng: number; lat: number } {
		return { lng: this.center[0], lat: this.center[1] };
	}

	getBounds(): MockLngLatBounds {
		const bounds =
			this.explicitBounds ??
			computeBoundsForCenterZoom(
				this.center,
				this.zoom,
				currentViewport.width,
				currentViewport.height,
			);
		const [[west, south], [east, north]] = bounds;
		return {
			getWest: () => west,
			getSouth: () => south,
			getEast: () => east,
			getNorth: () => north,
			getSouthWest: () => ({ lng: west, lat: south }),
			getNorthEast: () => ({ lng: east, lat: north }),
			toArray: () => [
				[west, south],
				[east, north],
			],
			contains: (lngLat) => {
				const lng = Array.isArray(lngLat) ? lngLat[0] : lngLat.lng;
				const lat = Array.isArray(lngLat) ? lngLat[1] : lngLat.lat;
				return lng >= west && lng <= east && lat >= south && lat <= north;
			},
		};
	}

	project(lngLat: [number, number] | { lng: number; lat: number }): {
		x: number;
		y: number;
	} {
		const lng = Array.isArray(lngLat) ? lngLat[0] : lngLat.lng;
		const lat = Array.isArray(lngLat) ? lngLat[1] : lngLat.lat;
		const b = this.getBounds();
		const west = b.getWest();
		const east = b.getEast();
		const south = b.getSouth();
		const north = b.getNorth();
		const w = currentViewport.width;
		const h = currentViewport.height;
		if (w <= 0 || h <= 0 || east === west || north === south) {
			return { x: 0, y: 0 };
		}
		const x = ((lng - west) / (east - west)) * w;
		const y = ((north - lat) / (north - south)) * h;
		return { x, y };
	}

	unproject(point: { x: number; y: number }): { lng: number; lat: number } {
		const b = this.getBounds();
		const w = Math.max(currentViewport.width, 1);
		const h = Math.max(currentViewport.height, 1);
		const lng = b.getWest() + (point.x / w) * (b.getEast() - b.getWest());
		const lat = b.getNorth() - (point.y / h) * (b.getNorth() - b.getSouth());
		return { lng, lat };
	}

	getSource(id: string): StoredSourceEntry | undefined {
		return this.sources.get(id);
	}

	addSource(
		id: string,
		source: { type: string; data?: GeoJsonFeatureCollectionLike },
	): void {
		const entry: StoredSourceEntry = {
			id,
			type: source.type,
			data: source.data,
			setData: (nextData: GeoJsonFeatureCollectionLike) => {
				entry.data = nextData;
			},
		};
		this.sources.set(id, entry);
	}

	removeSource(id: string): void {
		this.sources.delete(id);
	}

	getLayer(id: string): StoredLayerEntry | undefined {
		return this.layers.get(id);
	}

	addLayer(layer: StoredLayerEntry): void {
		this.layers.set(layer.id, layer);
	}

	removeLayer(id: string): void {
		this.layers.delete(id);
	}

	setLayoutProperty(): void {}

	setPaintProperty(): void {}

	queryRenderedFeatures(
		point: { x: number; y: number },
		options?: { layers?: string[] },
	): Array<{
		id: string | number | undefined;
		layer: { id: string };
		properties: Record<string, unknown>;
		geometry: { type: string; coordinates: unknown };
	}> {
		const targetLayers = options?.layers
			? options.layers
					.map((id) => this.layers.get(id))
					.filter((l): l is StoredLayerEntry => l !== undefined)
			: Array.from(this.layers.values());

		const hits: Array<{
			id: string | number | undefined;
			layer: { id: string };
			properties: Record<string, unknown>;
			geometry: { type: string; coordinates: unknown };
			distSq: number;
		}> = [];

		for (const layer of targetLayers) {
			if (!layer.source) {
				continue;
			}
			const source = this.sources.get(layer.source);
			const features = source?.data?.features ?? [];
			for (const feature of features) {
				if (
					feature.geometry.type === "Point" &&
					Array.isArray(feature.geometry.coordinates) &&
					feature.geometry.coordinates.length >= 2
				) {
					const coords = feature.geometry.coordinates as [number, number];
					const projected = this.project(coords);
					const dx = projected.x - point.x;
					const dy = projected.y - point.y;
					const distSq = dx * dx + dy * dy;
					if (distSq <= 400) {
						hits.push({
							id: feature.id,
							layer: { id: layer.id },
							properties: { ...(feature.properties ?? {}) },
							geometry: feature.geometry,
							distSq,
						});
					}
				}
			}
		}

		hits.sort((a, b) => a.distSq - b.distSq);
		return hits.map(({ distSq: _unused, ...rest }) => {
			void _unused;
			return rest;
		});
	}

	on(
		event: string,
		layerOrListener: string | EventListenerFn,
		maybeListener?: EventListenerFn,
	): void {
		if (typeof layerOrListener === "function") {
			let set = this.globalListeners.get(event);
			if (!set) {
				set = new Set();
				this.globalListeners.set(event, set);
			}
			set.add(layerOrListener);
			return;
		}
		if (typeof maybeListener === "function") {
			let layerMap = this.layerListeners.get(event);
			if (!layerMap) {
				layerMap = new Map();
				this.layerListeners.set(event, layerMap);
			}
			let set = layerMap.get(layerOrListener);
			if (!set) {
				set = new Set();
				layerMap.set(layerOrListener, set);
			}
			set.add(maybeListener);
		}
	}

	off(
		event: string,
		layerOrListener: string | EventListenerFn,
		maybeListener?: EventListenerFn,
	): void {
		if (typeof layerOrListener === "function") {
			this.globalListeners.get(event)?.delete(layerOrListener);
			return;
		}
		if (typeof maybeListener === "function") {
			this.layerListeners.get(event)?.get(layerOrListener)?.delete(maybeListener);
		}
	}

	once(event: string, listener: EventListenerFn): void {
		const wrapper: EventListenerFn = (payload) => {
			this.off(event, wrapper);
			listener(payload);
		};
		this.on(event, wrapper);
	}

	emit(event: string, payload: unknown): void {
		for (const listener of this.globalListeners.get(event) ?? []) {
			listener(payload);
		}
	}

	zoomIn(): void {
		this.zoom = Math.min(18, this.zoom + 1);
		this.explicitBounds = null;
		this.emit("zoom", {});
		this.emit("move", {});
	}

	zoomOut(): void {
		this.zoom = Math.max(11.5, this.zoom - 1);
		this.explicitBounds = null;
		this.emit("zoom", {});
		this.emit("move", {});
	}

	resetNorth(): void {
		this.bearing = 0;
		this.emit("rotate", {});
	}

	flyTo(options: {
		center?: [number, number];
		zoom?: number;
		bearing?: number;
	}): void {
		if (options.center) {
			this.center = [...options.center];
		}
		if (typeof options.zoom === "number") {
			this.zoom = options.zoom;
		}
		if (typeof options.bearing === "number") {
			this.bearing = options.bearing;
		}
		this.explicitBounds = null;
		this.emit("move", {});
		this.emit("zoom", {});
		this.emit("moveend", {});
	}

	easeTo(options: { center?: [number, number]; zoom?: number }): void {
		this.flyTo(options);
	}

	jumpTo(options: { center?: [number, number]; zoom?: number }): void {
		this.flyTo(options);
	}

	resize(): void {
		this.canvas.width = currentViewport.width;
		this.canvas.height = currentViewport.height;
		this.emit("resize", {});
	}

	remove(): void {
		this.removed = true;
		this.globalListeners.clear();
		this.layerListeners.clear();
		this.markers.clear();
	}

	registerMarker(marker: MockMarker): void {
		this.markers.add(marker);
	}

	unregisterMarker(marker: MockMarker): void {
		this.markers.delete(marker);
	}

	getMarkers(): Array<{
		marker: MockMarker;
		coordinates: [number, number];
		element: HTMLElement;
	}> {
		return Array.from(this.markers).map((marker) => {
			const lngLat = marker.getLngLat();
			return {
				marker,
				coordinates: [lngLat.lng, lngLat.lat],
				element: marker.getElement(),
			};
		});
	}

	setTestBounds(bounds: [[number, number], [number, number]], zoom?: number): void {
		this.explicitBounds = [
			[bounds[0][0], bounds[0][1]],
			[bounds[1][0], bounds[1][1]],
		];
		this.center = [
			(bounds[0][0] + bounds[1][0]) / 2,
			(bounds[0][1] + bounds[1][1]) / 2,
		];
		if (typeof zoom === "number") {
			this.zoom = zoom;
		}
		this.emit("move", {});
		this.emit("zoom", {});
		this.emit("moveend", {});
	}

	setTestCenterZoom(center: [number, number], zoom: number): void {
		this.explicitBounds = null;
		this.center = [...center];
		this.zoom = zoom;
		this.emit("move", {});
		this.emit("zoom", {});
		this.emit("moveend", {});
	}

	getAllGeoJsonPointFeatures(): Array<{
		sourceId: string;
		id: string | number | undefined;
		coordinates: [number, number];
		properties: Record<string, unknown>;
	}> {
		const results: Array<{
			sourceId: string;
			id: string | number | undefined;
			coordinates: [number, number];
			properties: Record<string, unknown>;
		}> = [];

		for (const [sourceId, source] of this.sources.entries()) {
			for (const feature of source.data?.features ?? []) {
				if (
					feature.geometry.type === "Point" &&
					Array.isArray(feature.geometry.coordinates) &&
					feature.geometry.coordinates.length >= 2
				) {
					results.push({
						sourceId,
						id: feature.id,
						coordinates: [
							Number(feature.geometry.coordinates[0]),
							Number(feature.geometry.coordinates[1]),
						],
						properties: { ...(feature.properties ?? {}) },
					});
				}
			}
		}

		return results;
	}

	triggerClickOnStationFeature(stationId: string): boolean {
		const features = this.getAllGeoJsonPointFeatures();
		const target = features.find(
			(f) =>
				f.id === stationId ||
				f.properties.id === stationId ||
				f.properties.stationId === stationId,
		);
		if (!target) {
			const matchingMarker = Array.from(this.markers).find((m) => {
				const el = m.getElement();
				return (
					el.dataset.stationId === stationId ||
					el.id === stationId ||
					el.getAttribute("data-station-id") === stationId
				);
			});
			if (matchingMarker) {
				matchingMarker.getElement().click();
				return true;
			}
			return false;
		}
		const point = this.project(target.coordinates);
		const lngLat = { lng: target.coordinates[0], lat: target.coordinates[1] };

		const matchingLayers = Array.from(this.layers.values()).filter(
			(l) => l.source === target.sourceId,
		);
		const eventPayload = {
			point,
			lngLat,
			features: matchingLayers.map((l) => ({
				id: target.id,
				layer: { id: l.id },
				properties: target.properties,
				geometry: { type: "Point", coordinates: target.coordinates },
			})),
		};

		this.emit("click", eventPayload);

		const layerClickMap = this.layerListeners.get("click");
		if (layerClickMap) {
			for (const layer of matchingLayers) {
				for (const listener of layerClickMap.get(layer.id) ?? []) {
					listener(eventPayload);
				}
			}
		}

		return true;
	}
}

export class MockAttributionControl {
	readonly options: unknown;
	constructor(options?: unknown) {
		this.options = options;
	}
}

export class MockMarker {
	private lngLat: [number, number] = [0, 0];
	private readonly el: HTMLElement;
	private map: MockMapLibreInstance | null = null;

	constructor(options?: { element?: HTMLElement }) {
		this.el = options?.element ?? document.createElement("div");
		this.el.classList.add("maplibregl-marker");
	}

	setLngLat(coords: [number, number] | { lng: number; lat: number }): this {
		this.lngLat = Array.isArray(coords)
			? [coords[0], coords[1]]
			: [coords.lng, coords.lat];
		return this;
	}
	getLngLat(): { lng: number; lat: number } {
		return { lng: this.lngLat[0], lat: this.lngLat[1] };
	}
	addTo(map: MockMapLibreInstance): this {
		this.map = map;
		map.registerMarker(this);
		if (!this.el.parentElement) {
			map.getContainer().appendChild(this.el);
		}
		return this;
	}
	remove(): void {
		this.map?.unregisterMarker(this);
		this.el.remove();
		this.map = null;
	}
	getElement(): HTMLElement {
		return this.el;
	}
}

export {
	MockAttributionControl as AttributionControl,
	MockMapLibreInstance as Map,
	MockMarker as Marker,
};
export const addProtocol = vi.fn();
export const removeProtocol = vi.fn();
export const setWorkerUrl = vi.fn();
