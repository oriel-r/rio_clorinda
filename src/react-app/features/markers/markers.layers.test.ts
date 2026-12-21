import { describe, expect, it } from "vitest";
import {
	createMarkersLayerDefinition,
	MARKERS_CIRCLE_LAYER_ID,
	MARKERS_HIT_LAYER_ID,
	MARKERS_ICON_LAYER_ID,
	MARKERS_ICON_MIN_ZOOM,
	MARKERS_LAYER_ID,
	markersToFeatureCollection,
} from "./markers.layers";
import { MARKER_TYPE_META } from "./marker-types";
import type { MarkerResponse } from "../../../shared/markers";

const marker: MarkerResponse = {
	id: "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60",
	type: "calle-inundada",
	status: "active",
	moderationStatus: "approved",
	description: "Agua hasta la vereda",
	contactPhone: null,
	donationCategories: [],
	lng: -57.7,
	lat: -25.28,
	createdAt: "2026-12-14T00:00:00.000Z",
	updatedAt: "2026-12-14T00:00:00.000Z",
	images: [],
	isOwner: false,
	followUpPending: false,
	followUpMuted: false,
	lastConfirmedActiveAt: null,
};

describe("markers layers", () => {
	it("maps markers to point features in lng/lat order with their type", () => {
		expect(markersToFeatureCollection([marker])).toEqual({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					id: marker.id,
					geometry: { type: "Point", coordinates: [-57.7, -25.28] },
					properties: { markerId: marker.id, type: "calle-inundada" },
				},
			],
		});
	});

	it("excludes markers whose type is filtered out by the visibility predicate", () => {
		const arbolMarker: MarkerResponse = {
			...marker,
			id: "arbol-id",
			type: "arbol-caido",
		};
		const collection = markersToFeatureCollection(
			[marker, arbolMarker],
			(candidate) => candidate.type === "calle-inundada",
		);
		expect(collection.features).toHaveLength(1);
		expect(collection.features[0]?.id).toBe(marker.id);
	});

	it("keeps pending_review markers visible and excludes resolved markers from the map features", () => {
		const collection = markersToFeatureCollection([
			marker,
			{
				...marker,
				id: "pending-review-id",
				status: "pending_review" as const,
			},
			{ ...marker, id: "resolved-id", status: "resolved" as const },
		]);
		expect(collection.features).toHaveLength(2);
		expect(collection.features[0]?.id).toBe(marker.id);
		expect(collection.features[1]?.id).toBe("pending-review-id");
	});

	it("defines an interactive, toggleable layer", () => {
		const definition = createMarkersLayerDefinition([]);
		expect(definition.id).toBe(MARKERS_LAYER_ID);
		expect(definition.interactive).toBe(true);
		expect(definition.visible).toBe(true);
	});

	it("colors circles by marker type with a gray legacy fallback", () => {
		const definition = createMarkersLayerDefinition([marker]);
		const circleLayer = definition.layers.find(
			(layer) => layer.id === MARKERS_CIRCLE_LAYER_ID,
		);
		expect(circleLayer?.type).toBe("circle");
		if (circleLayer?.type !== "circle") {
			throw new Error("expected circle layer");
		}
		expect(circleLayer.paint?.["circle-color"]).toEqual([
			"match",
			["get", "type"],
			"calle-inundada",
			MARKER_TYPE_META["calle-inundada"].colorHex,
			"arbol-caido",
			MARKER_TYPE_META["arbol-caido"].colorHex,
			"poste-caido",
			MARKER_TYPE_META["poste-caido"].colorHex,
			"punto-de-donaciones",
			MARKER_TYPE_META["punto-de-donaciones"].colorHex,
			MARKER_TYPE_META["sin-clasificar"].colorHex,
		]);
	});

	it("adds a zoom-gated symbol layer with one icon image per type", () => {
		const definition = createMarkersLayerDefinition([marker]);
		const iconLayer = definition.layers.find(
			(layer) => layer.id === MARKERS_ICON_LAYER_ID,
		);
		expect(iconLayer?.type).toBe("symbol");
		if (iconLayer?.type !== "symbol") {
			throw new Error("expected symbol layer");
		}
		expect(iconLayer.minzoom).toBe(MARKERS_ICON_MIN_ZOOM);
		expect(iconLayer.layout?.["icon-image"]).toEqual([
			"match",
			["get", "type"],
			"calle-inundada",
			"marker-icon-calle-inundada",
			"arbol-caido",
			"marker-icon-arbol-caido",
			"poste-caido",
			"marker-icon-poste-caido",
			"punto-de-donaciones",
			"marker-icon-punto-de-donaciones",
			"marker-icon-sin-clasificar",
		]);
		expect(iconLayer.layout?.["icon-allow-overlap"]).toBe(false);
		expect(iconLayer.layout?.["icon-anchor"]).toBe("center");
		expect(iconLayer.layout?.["icon-size"]).toEqual([
			"interpolate",
			["linear"],
			["zoom"],
			MARKERS_ICON_MIN_ZOOM,
			0.5,
			16.5,
			0.92,
		]);
		expect(iconLayer.paint?.["icon-opacity"]).toEqual([
			"interpolate",
			["linear"],
			["zoom"],
			MARKERS_ICON_MIN_ZOOM,
			0,
			15.2,
			1,
		]);

		const circleIndex = definition.layers.findIndex(
			(layer) => layer.id === MARKERS_CIRCLE_LAYER_ID,
		);
		const iconIndex = definition.layers.findIndex(
			(layer) => layer.id === MARKERS_ICON_LAYER_ID,
		);
		expect(iconIndex).toBeGreaterThan(circleIndex);
	});

	it("adds a transparent enlarged hit layer for touch targets", () => {
		const definition = createMarkersLayerDefinition([marker]);
		const hitLayer = definition.layers.find(
			(layer) => layer.id === MARKERS_HIT_LAYER_ID,
		);
		expect(hitLayer?.type).toBe("circle");
		if (hitLayer?.type !== "circle") {
			throw new Error("expected hit circle layer");
		}
		expect(hitLayer.paint?.["circle-radius"]).toBe(20);
		expect(hitLayer.paint?.["circle-opacity"]).toBe(0);
	});
});
