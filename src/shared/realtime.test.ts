import { describe, expect, it } from "vitest";
import {
	buildRealtimeChangeMessage,
	buildRealtimeHelloMessage,
	realtimeResourceSchema,
	realtimeServerMessageSchema,
} from "./realtime";

describe("realtime shared contract", () => {
	it("lists the public realtime resources", () => {
		expect(realtimeResourceSchema.options).toEqual([
			"markers",
			"pumping-stations",
			"hydrometry",
			"weather",
			"road-closures",
			"sentinel",
		]);
	});

	it("parses hello and change server messages", () => {
		expect(
			realtimeServerMessageSchema.parse(buildRealtimeHelloMessage()),
		).toEqual({ v: 1, type: "hello" });

		const change = buildRealtimeChangeMessage(
			"markers",
			new Date("2026-12-16T12:00:00.000Z"),
		);
		expect(realtimeServerMessageSchema.parse(change)).toEqual({
			v: 1,
			type: "change",
			resource: "markers",
			at: "2026-12-16T12:00:00.000Z",
		});
	});

	it("rejects unknown resources, versions, and malformed timestamps", () => {
		expect(
			realtimeServerMessageSchema.safeParse({
				v: 1,
				type: "change",
				resource: "settings",
				at: "2026-12-16T12:00:00.000Z",
			}).success,
		).toBe(false);
		expect(
			realtimeServerMessageSchema.safeParse({
				v: 2,
				type: "change",
				resource: "markers",
				at: "2026-12-16T12:00:00.000Z",
			}).success,
		).toBe(false);
		expect(
			realtimeServerMessageSchema.safeParse({
				v: 1,
				type: "change",
				resource: "markers",
				at: "not-a-date",
			}).success,
		).toBe(false);
	});
});
