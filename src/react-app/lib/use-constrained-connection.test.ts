import { describe, expect, it } from "vitest";
import { getConnectionInfo } from "@/lib/use-constrained-connection";

describe("getConnectionInfo", () => {
	it("is unconstrained when the Connection API is unavailable", () => {
		expect(getConnectionInfo(undefined)).toEqual({
			saveData: false,
			effectiveType: null,
			constrained: false,
		});
	});

	it("treats Data Saver as constrained even on 4g", () => {
		expect(
			getConnectionInfo({ saveData: true, effectiveType: "4g" }).constrained,
		).toBe(true);
	});

	it.each(["slow-2g", "2g", "3g"])(
		"treats effectiveType %s as constrained",
		(effectiveType) => {
			expect(getConnectionInfo({ effectiveType }).constrained).toBe(true);
		},
	);

	it("treats 4g without Data Saver as unconstrained", () => {
		expect(getConnectionInfo({ effectiveType: "4g" })).toEqual({
			saveData: false,
			effectiveType: "4g",
			constrained: false,
		});
	});
});
