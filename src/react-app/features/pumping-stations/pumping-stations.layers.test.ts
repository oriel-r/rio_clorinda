import { describe, expect, it } from "vitest";
import { PUMPING_STATION_STATUS_META } from "./pumping-station-status";
import {
	createPumpingStationsLayerDefinition,
	PUMPING_STATIONS_STATUS_LAYER_ID,
	pumpingStationsToFeatureCollection,
} from "./pumping-stations.layers";

const station = {
	id: "zanjon-centrico",
	name: "Zanjón",
	lng: -57.71,
	lat: -25.28,
	status: "running" as const,
	statusUpdatedAt: null,
};

describe("pumping stations layers", () => {
	it("maps stations to point features carrying their status", () => {
		expect(pumpingStationsToFeatureCollection([station])).toEqual({
			type: "FeatureCollection",
			features: [
				{
					type: "Feature",
					id: "zanjon-centrico",
					geometry: { type: "Point", coordinates: [-57.71, -25.28] },
					properties: { pumpingStationId: "zanjon-centrico", status: "running" },
				},
			],
		});
	});

	it("colors the status dot grey, green and yellow", () => {
		const layer = createPumpingStationsLayerDefinition([]).layers.find(
			(l) => l.id === PUMPING_STATIONS_STATUS_LAYER_ID,
		);
		const color = (layer?.paint as Record<string, unknown>)["circle-color"];
		expect(color).toEqual([
			"match",
			["get", "status"],
			"running",
			PUMPING_STATION_STATUS_META.running.colorHex,
			"stopped",
			PUMPING_STATION_STATUS_META.stopped.colorHex,
			PUMPING_STATION_STATUS_META.unknown.colorHex,
		]);
		expect(PUMPING_STATION_STATUS_META.unknown.colorHex).toBe("#71717a");
	});
});
