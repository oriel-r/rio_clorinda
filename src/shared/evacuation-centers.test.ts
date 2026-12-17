import { describe, expect, it } from "vitest";
import {
	evacuationCenterIdParamSchema,
	evacuationCenterListResponseSchema,
	evacuationCenterResponseSchema,
} from "./evacuation-centers";

describe("evacuationCenterResponseSchema", () => {
	it("accepts a valid evacuation center", () => {
		const result = evacuationCenterResponseSchema.safeParse({
			id: "escuela-12",
			name: "Escuela N° 12",
			lng: -57.72,
			lat: -25.29,
		});
		expect(result.success).toBe(true);
	});

	it("rejects a center missing required fields", () => {
		expect(evacuationCenterResponseSchema.safeParse({ id: "x" }).success).toBe(
			false,
		);
	});
});

describe("evacuationCenterListResponseSchema", () => {
	it("accepts a list payload", () => {
		const result = evacuationCenterListResponseSchema.safeParse({
			evacuationCenters: [
				{ id: "escuela-12", name: "Escuela N° 12", lng: -57.72, lat: -25.29 },
			],
		});
		expect(result.success).toBe(true);
	});
});

describe("evacuationCenterIdParamSchema", () => {
	it("accepts a slug id and rejects invalid ids", () => {
		expect(evacuationCenterIdParamSchema.safeParse({ id: "escuela-12" }).success).toBe(
			true,
		);
		expect(evacuationCenterIdParamSchema.safeParse({ id: "Bad ID" }).success).toBe(
			false,
		);
	});
});
