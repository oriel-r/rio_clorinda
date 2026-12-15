import { describe, expect, it } from "vitest";
import {
	pumpingStationIdParamSchema,
	updatePumpingStationBodySchema,
} from "./pumping-stations";

describe("pumping stations contracts", () => {
	it("accepts the three defined statuses only", () => {
		for (const status of ["unknown", "running", "stopped"]) {
			expect(updatePumpingStationBodySchema.safeParse({ status }).success).toBe(
				true,
			);
		}
		expect(
			updatePumpingStationBodySchema.safeParse({ status: "off" }).success,
		).toBe(false);
	});

	it("accepts slug ids only", () => {
		expect(pumpingStationIdParamSchema.safeParse({ id: "zanjon-centrico" }).success).toBe(true);
		expect(pumpingStationIdParamSchema.safeParse({ id: "Bad Id" }).success).toBe(false);
	});
});
