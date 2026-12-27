import { describe, expect, it, vi } from "vitest";
import {
	createTrackedCustomLayerIds,
	getInteractiveSubLayerMap,
	type MapSyncTarget,
	syncCustomLayersToMap,
} from "@/features/map/layer-sync";
import type { CustomMapLayerDefinition } from "@/features/map/layers.types";

function createFakeMapTarget() {
	const sources = new Map<
		string,
		{
			spec: unknown;
			setData?: ReturnType<typeof vi.fn<(data: unknown) => void>>;
			updateImage?: ReturnType<typeof vi.fn<(opts: unknown) => void>>;
		}
	>();
	const layers = new Map<
		string,
		{ spec: unknown; beforeId?: string; visibility?: string; paint: Record<string, number> }
	>();
	const addedOrder: string[] = [];

	const target: MapSyncTarget = {
		getStyle: () => ({
			layers: [
				{ id: "water", type: "fill" },
				{ id: "places_label", type: "symbol" },
			] as never,
		}),
		getSource: (id) => sources.get(id),
		addSource: (id, spec) => {
			sources.set(id, {
				spec,
				setData:
					spec.type === "geojson" ? vi.fn<(data: unknown) => void>() : undefined,
				updateImage:
					spec.type === "image" ? vi.fn<(opts: unknown) => void>() : undefined,
			});
		},
		removeSource: (id) => {
			sources.delete(id);
		},
		getLayer: (id) => layers.get(id),
		addLayer: (layer, beforeId) => {
			const id = (layer as { id: string }).id;
			addedOrder.push(id);
			layers.set(id, { spec: layer, beforeId, paint: {} });
		},
		removeLayer: (id) => {
			layers.delete(id);
		},
		setLayoutProperty: (layerId, _name, value) => {
			const entry = layers.get(layerId);
			if (entry) {
				entry.visibility = value;
			}
		},
		setPaintProperty: (layerId, name, value) => {
			const entry = layers.get(layerId);
			if (entry) {
				entry.paint[name] = value;
			}
		},
	};

	return { target, sources, layers, addedOrder };
}

describe("layer-sync", () => {
	it("adds GeoJSON, PMTiles, and raster layers in order with proper slots and opacity", () => {
		const { target, sources, layers, addedOrder } = createFakeMapTarget();
		const tracked = createTrackedCustomLayerIds();

		const definitions: CustomMapLayerDefinition[] = [
			{
				id: "overlay-top",
				sourceId: "raster-src",
				source: {
					type: "raster",
					tiles: ["https://tiles.example.com/{z}/{x}/{y}.png"],
					tileSize: 256,
				},
				slot: "top",
				order: 20,
				opacity: 0.5,
				layers: [
					{
						id: "raster-layer",
						type: "raster",
						source: "raster-src",
						paint: { "raster-opacity": 0.8 },
					},
				],
			},
			{
				id: "barrios",
				sourceId: "barrios-src",
				source: {
					type: "pmtiles-vector",
					url: "https://r2.example.com/barrios.pmtiles",
				},
				slot: "below-labels",
				order: 5,
				visible: false,
				layers: [
					{
						id: "barrios-fill",
						type: "fill",
						source: "barrios-src",
						"source-layer": "barrios",
						paint: { "fill-opacity": 0.4 },
					},
				],
			},
			{
				id: "rios",
				sourceId: "rios-src",
				source: {
					type: "geojson",
					data: { type: "FeatureCollection", features: [] },
				},
				order: 10,
				interactive: true,
				layers: [
					{
						id: "rios-line",
						type: "line",
						source: "rios-src",
					},
				],
			},
		];

		syncCustomLayersToMap(target, definitions, tracked);

		expect(addedOrder).toEqual(["barrios-fill", "rios-line", "raster-layer"]);
		expect(sources.get("barrios-src")?.spec).toEqual({
			type: "vector",
			url: "pmtiles://https://r2.example.com/barrios.pmtiles",
		});
		expect(layers.get("barrios-fill")?.beforeId).toBe("places_label");
		expect(layers.get("barrios-fill")?.visibility).toBe("none");
		expect(layers.get("rios-line")?.beforeId).toBe("places_label");
		expect(layers.get("rios-line")?.visibility).toBe("visible");
		expect(layers.get("raster-layer")?.beforeId).toBeUndefined();
		expect(layers.get("raster-layer")?.paint["raster-opacity"]).toBeCloseTo(0.4);

		// Verify GeoJSON update calls setData without recreating source and removes deleted layers
		const updatedGeoJson = {
			type: "FeatureCollection" as const,
			features: [
				{
					type: "Feature" as const,
					geometry: { type: "Point" as const, coordinates: [-57.7, -25.28] },
					properties: {},
				},
			],
		};
		syncCustomLayersToMap(
			target,
			[
				{
					...definitions[2],
					source: { type: "geojson", data: updatedGeoJson },
				},
			],
			tracked,
		);

		expect(sources.get("rios-src")?.setData).toHaveBeenCalledWith(updatedGeoJson);
		expect(layers.has("barrios-fill")).toBe(false);
		expect(sources.has("barrios-src")).toBe(false);
		expect(layers.has("raster-layer")).toBe(false);
		expect(sources.has("raster-src")).toBe(false);
	});

	it("returns only visible interactive sub-layers", () => {
		const map = getInteractiveSubLayerMap([
			{
				id: "visible-interactive",
				sourceId: "s1",
				source: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
				interactive: true,
				visible: true,
				layers: [{ id: "sub-1", type: "circle", source: "s1" }],
			},
			{
				id: "hidden-interactive",
				sourceId: "s2",
				source: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
				interactive: true,
				visible: false,
				layers: [{ id: "sub-2", type: "circle", source: "s2" }],
			},
			{
				id: "visible-static",
				sourceId: "s3",
				source: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
				interactive: false,
				layers: [{ id: "sub-3", type: "circle", source: "s3" }],
			},
		]);

		expect(Array.from(map.entries())).toEqual([["sub-1", "visible-interactive"]]);
	});

	it("adds image sources below labels and calls updateImage only when URL changes", () => {
		const { target, sources, layers } = createFakeMapTarget();
		const tracked = createTrackedCustomLayerIds();
		const coords: [
			[number, number],
			[number, number],
			[number, number],
			[number, number],
		] = [
			[-57.86, -25.16],
			[-57.52, -25.16],
			[-57.52, -25.4],
			[-57.86, -25.4],
		];
		const baseDef: CustomMapLayerDefinition = {
			id: "sentinel-2-water",
			sourceId: "sentinel-2-src",
			source: {
				type: "image",
				url: "/api/sentinel/scans/s2-1/image",
				coordinates: coords,
			},
			slot: "below-labels",
			order: 1,
			opacity: 0.7,
			layers: [
				{
					id: "sentinel-2-raster",
					type: "raster",
					source: "sentinel-2-src",
					paint: { "raster-opacity": 1 },
				},
			],
		};

		syncCustomLayersToMap(target, [baseDef], tracked);
		expect(layers.get("sentinel-2-raster")?.beforeId).toBe("places_label");
		expect(layers.get("sentinel-2-raster")?.paint["raster-opacity"]).toBeCloseTo(0.7);
		const updateImage = sources.get("sentinel-2-src")?.updateImage;
		expect(updateImage).not.toHaveBeenCalled();

		// Opacity-only change should not reload the image.
		syncCustomLayersToMap(target, [{ ...baseDef, opacity: 0.4 }], tracked);
		expect(updateImage).not.toHaveBeenCalled();
		expect(layers.get("sentinel-2-raster")?.paint["raster-opacity"]).toBeCloseTo(0.4);

		// URL change triggers updateImage once.
		syncCustomLayersToMap(
			target,
			[
				{
					...baseDef,
					source: {
						type: "image",
						url: "/api/sentinel/scans/s2-2/image",
						coordinates: coords,
					},
				},
			],
			tracked,
		);
		expect(updateImage).toHaveBeenCalledTimes(1);
		expect(updateImage).toHaveBeenCalledWith({
			url: "/api/sentinel/scans/s2-2/image",
			coordinates: coords,
		});

		// Removing clears tracked URL.
		syncCustomLayersToMap(target, [], tracked);
		expect(tracked.imageSourceUrls.has("sentinel-2-src")).toBe(false);
	});
});
