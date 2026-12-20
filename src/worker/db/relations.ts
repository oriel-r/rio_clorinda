import { defineRelations } from "drizzle-orm";
import * as schema from "./schema";

export const relations = defineRelations(schema, (r) => ({
	hydrometryStations: {
		trendPoints: r.many.hydrometryTrendPoints({
			from: r.hydrometryStations.id,
			to: r.hydrometryTrendPoints.stationId,
		}),
	},
	hydrometryTrendPoints: {
		station: r.one.hydrometryStations({
			from: r.hydrometryTrendPoints.stationId,
			to: r.hydrometryStations.id,
			optional: false,
		}),
	},
	markers: {
		images: r.many.markerImages({
			from: r.markers.id,
			to: r.markerImages.markerId,
		}),
		resolutionReviews: r.many.markerResolutionReviews({
			from: r.markers.id,
			to: r.markerResolutionReviews.markerId,
		}),
	},
	markerImages: {
		marker: r.one.markers({
			from: r.markerImages.markerId,
			to: r.markers.id,
			optional: false,
		}),
	},
	markerResolutionReviews: {
		marker: r.one.markers({
			from: r.markerResolutionReviews.markerId,
			to: r.markers.id,
			optional: false,
		}),
	},
}));
