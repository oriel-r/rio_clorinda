import type { GeoJSONSource } from "maplibre-gl";
import type { MapLayerSpecification } from "@/features/map/basemap-style";

export type GeoJsonSourceData = Parameters<GeoJSONSource["setData"]>[0];

export type MapLayerSlot = "below-labels" | "top";

export interface GeoJsonLayerSourceConfig {
	type: "geojson";
	data: GeoJsonSourceData;
	cluster?: boolean;
	clusterMaxZoom?: number;
	clusterRadius?: number;
}

export interface PmtilesVectorLayerSourceConfig {
	type: "pmtiles-vector";
	url: string;
	attribution?: string;
}

export interface RasterLayerSourceConfig {
	type: "raster";
	tiles?: string[];
	url?: string;
	tileSize?: number;
	bounds?: [number, number, number, number];
	attribution?: string;
}

export interface ImageLayerSourceConfig {
	type: "image";
	url: string;
	coordinates: [
		[number, number],
		[number, number],
		[number, number],
		[number, number],
	];
}

export type MapLayerSourceConfig =
	| GeoJsonLayerSourceConfig
	| PmtilesVectorLayerSourceConfig
	| RasterLayerSourceConfig
	| ImageLayerSourceConfig;

export interface CustomMapLayerDefinition {
	id: string;
	sourceId: string;
	source: MapLayerSourceConfig;
	layers: ReadonlyArray<MapLayerSpecification>;
	slot?: MapLayerSlot;
	order?: number;
	visible?: boolean;
	opacity?: number;
	interactive?: boolean;
}

export interface SelectedMapFeature {
	layerId: string;
	mapLayerId: string;
	lngLat: [number, number];
	properties: Record<string, unknown>;
	featureId?: string | number;
}
