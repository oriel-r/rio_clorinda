import { describe, expect, it } from "vitest";
import {
	createRoadClosureBodySchema,
	isRoadClosureVisible,
	resolveRoadClosureState,
	roadClosureIdParamSchema,
	updateRoadClosureBodySchema,
} from "./road-closures";

describe("road closures shared contracts", () => {
	it("validates custom slugs and lowercase UUIDs", () => {
		expect(
			roadClosureIdParamSchema.safeParse({ id: "san-ignacio-de-loyola" })
				.success,
		).toBe(true);
		expect(
			roadClosureIdParamSchema.safeParse({
				id: "11111111-1111-4111-8111-111111111111",
			}).success,
		).toBe(true);
		expect(
			roadClosureIdParamSchema.safeParse({ id: "Invalid_Slug" }).success,
		).toBe(false);
	});

	it("normalizes offset timestamps to UTC ISO strings and trims blank descriptions", () => {
		const parsed = createRoadClosureBodySchema.parse({
			id: "san-ignacio-de-loyola",
			title: "  Paso Internacional San Ignacio de Loyola  ",
			description: "   ",
			lng: -57.727228,
			lat: -25.265117,
			startsAt: "2026-12-21T00:00:00-03:00",
			endsAt: "2026-12-22T06:00:00-03:00",
		});

		expect(parsed).toEqual({
			id: "san-ignacio-de-loyola",
			title: "Paso Internacional San Ignacio de Loyola",
			description: null,
			lng: -57.727228,
			lat: -25.265117,
			startsAt: "2026-12-21T03:00:00.000Z",
			endsAt: "2026-12-22T09:00:00.000Z",
		});
	});

	it("rejects out-of-bounds coordinates and invalid time windows", () => {
		expect(
			createRoadClosureBodySchema.safeParse({
				title: "Corte fuera de zona",
				lng: -58.5,
				lat: -25.26,
			}).success,
		).toBe(false);

		expect(
			createRoadClosureBodySchema.safeParse({
				title: "Ventana invertida",
				lng: -57.72,
				lat: -25.26,
				startsAt: "2026-12-21T03:00:00.000Z",
				endsAt: "2026-12-21T03:00:00.000Z",
			}).success,
		).toBe(false);
	});

	it("validates patch payloads and allows explicit null clearing", () => {
		expect(updateRoadClosureBodySchema.safeParse({}).success).toBe(false);
		expect(
			updateRoadClosureBodySchema.parse({
				description: "  ",
				startsAt: null,
				endsAt: null,
			}),
		).toEqual({
			description: null,
			startsAt: null,
			endsAt: null,
		});
		expect(
			updateRoadClosureBodySchema.safeParse({
				startsAt: "2026-12-22T00:00:00Z",
				endsAt: "2026-12-21T00:00:00Z",
			}).success,
		).toBe(false);
	});

	it("resolves lifecycle state and visibility across time boundaries", () => {
		const closure = {
			startsAt: "2026-12-21T03:00:00.000Z",
			endsAt: "2026-12-22T03:00:00.000Z",
		};

		expect(
			resolveRoadClosureState(closure, Date.parse("2026-12-21T02:59:59.999Z")),
		).toBe("scheduled");
		expect(
			isRoadClosureVisible(closure, Date.parse("2026-12-21T02:59:59.999Z")),
		).toBe(true);

		expect(
			resolveRoadClosureState(closure, Date.parse("2026-12-21T03:00:00.000Z")),
		).toBe("active");
		expect(
			isRoadClosureVisible(closure, Date.parse("2026-12-21T03:00:00.000Z")),
		).toBe(true);

		expect(
			resolveRoadClosureState(closure, Date.parse("2026-12-22T03:00:00.000Z")),
		).toBe("expired");
		expect(
			isRoadClosureVisible(closure, Date.parse("2026-12-22T03:00:00.000Z")),
		).toBe(false);

		expect(
			resolveRoadClosureState(
				{ startsAt: null, endsAt: null },
				Date.parse("2026-12-21T00:00:00.000Z"),
			),
		).toBe("active");
	});
});
