import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMapLayerVisibilityStore, useMapStore } from "@/features/map";
import type { GeoJsonSourceData } from "@/features/map";
import { ROAD_CLOSURES_LAYER_ID } from "@/features/road-closures/road-closures.layers";
import { RoadClosuresMapOverlay } from "./RoadClosuresMapOverlay";

const mocks = vi.hoisted(() => ({
	closures: [] as Array<{
		id: string;
		title: string;
		description: string | null;
		lng: number;
		lat: number;
		startsAt: string | null;
		endsAt: string | null;
		createdAt: string;
		updatedAt: string;
	}>,
	registerLayer: vi.fn(),
	unregisterLayer: vi.fn(),
	updateGeoJsonData: vi.fn(),
	setSelectedFeature: vi.fn(),
}));

vi.mock("@/features/road-closures/use-road-closures", () => ({
	useRoadClosures: () => ({ data: mocks.closures }),
}));

vi.mock("@/features/road-closures/road-closure-icon-image", async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import("@/features/road-closures/road-closure-icon-image")
		>();
	return {
		...actual,
		registerRoadClosureIconImages: vi.fn().mockResolvedValue(undefined),
	};
});

describe("RoadClosuresMapOverlay", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-12-21T02:59:55.000Z"));
		mocks.closures = [
			{
				id: "san-ignacio-de-loyola",
				title: "Paso Internacional San Ignacio de Loyola",
				description: "Circulación cortada en el paso internacional.",
				lng: -57.724472,
				lat: -25.264306,
				startsAt: "2026-12-21T03:00:00.000Z",
				endsAt: "2026-12-21T03:00:10.000Z",
				createdAt: "2026-12-20T21:35:00.000Z",
				updatedAt: "2026-12-20T21:35:00.000Z",
			},
		];
		mocks.registerLayer.mockReset();
		mocks.unregisterLayer.mockReset();
		mocks.updateGeoJsonData.mockReset();
		mocks.setSelectedFeature.mockReset();
		useMapLayerVisibilityStore.getState().resetLayerVisibility();
		useMapStore.setState({
			map: null,
			selectedFeature: null,
			registerLayer: mocks.registerLayer,
			unregisterLayer: mocks.unregisterLayer,
			updateGeoJsonData: mocks.updateGeoJsonData,
			setSelectedFeature: mocks.setSelectedFeature,
		});
	});

	afterEach(() => {
		vi.useRealTimers();
		useMapLayerVisibilityStore.getState().resetLayerVisibility();
		useMapStore.setState({ selectedFeature: null });
	});

	it("transitions automatically from scheduled to active and hides when expired", async () => {
		render(<RoadClosuresMapOverlay />);

		expect(mocks.registerLayer).toHaveBeenCalledTimes(1);
		const lastData = () =>
			mocks.updateGeoJsonData.mock.lastCall?.[1] as GeoJsonSourceData;

		expect(lastData().features[0]?.properties?.state).toBe("scheduled");

		await act(async () => {
			await vi.advanceTimersByTimeAsync(5_000);
		});
		expect(lastData().features[0]?.properties?.state).toBe("active");

		await act(async () => {
			await vi.advanceTimersByTimeAsync(10_000);
		});
		expect(lastData().features).toHaveLength(0);
	});

	it("clears the selected feature when the layer is hidden", () => {
		useMapStore.setState({
			selectedFeature: {
				layerId: ROAD_CLOSURES_LAYER_ID,
				mapLayerId: "road-closures-circles",
				lngLat: [-57.724472, -25.264306],
				properties: { roadClosureId: "san-ignacio-de-loyola" },
				featureId: "san-ignacio-de-loyola",
			},
		});
		useMapLayerVisibilityStore.getState().setRoadClosuresVisible(false);

		render(<RoadClosuresMapOverlay />);

		expect(
			screen.queryByRole("heading", {
				name: "Paso Internacional San Ignacio de Loyola",
			}),
		).not.toBeInTheDocument();
		expect(mocks.setSelectedFeature).toHaveBeenCalledWith(null);
	});
});
