import { describe, expect, it } from "vitest";
import {
	buildMarkerPhoneLinks,
	formatMarkerPhone,
	MAX_MARKER_PHONE_INPUT_LENGTH,
	normalizeMarkerPhone,
} from "./phone";

describe("normalizeMarkerPhone", () => {
	it("normalizes Argentine local, mobile 15, landline and E.164 formats", () => {
		expect(normalizeMarkerPhone("3718 562269")).toBe("+543718562269");
		expect(normalizeMarkerPhone("(03718) 42-2800")).toBe("+543718422800");
		expect(normalizeMarkerPhone("(03718) 15-562269")).toBe("+5493718562269");
		expect(normalizeMarkerPhone("+54 9 3718 562269")).toBe("+5493718562269");
		expect(normalizeMarkerPhone("+54 3704 434622")).toBe("+543704434622");
		expect(normalizeMarkerPhone("011 15 4455-6677")).toBe("+5491144556677");
		expect(normalizeMarkerPhone("370 15 4434622")).toBe("+5493704434622");
		expect(normalizeMarkerPhone("3715 15 412345")).toBe("+5493715412345");
		expect(normalizeMarkerPhone("5493718562269")).toBe("+5493718562269");
		expect(normalizeMarkerPhone("543704434622")).toBe("+543704434622");
	});

	it("normalizes international border numbers with + or 00 prefix", () => {
		expect(normalizeMarkerPhone("+595 981 123456")).toBe("+595981123456");
		expect(normalizeMarkerPhone("00595 981 123456")).toBe("+595981123456");
		expect(normalizeMarkerPhone("+55 45 99999-8888")).toBe("+5545999998888");
	});

	it("rejects blank, short, malformed and overly long inputs", () => {
		expect(normalizeMarkerPhone("")).toBeNull();
		expect(normalizeMarkerPhone("   ")).toBeNull();
		expect(normalizeMarkerPhone("562269")).toBeNull();
		expect(normalizeMarkerPhone("3718 abcdef")).toBeNull();
		expect(normalizeMarkerPhone("3718+562269")).toBeNull();
		expect(normalizeMarkerPhone("+0595 981 123456")).toBeNull();
		expect(normalizeMarkerPhone("+1234567")).toBeNull();
		expect(
			normalizeMarkerPhone(`+${"1".repeat(MAX_MARKER_PHONE_INPUT_LENGTH)}`),
		).toBeNull();
		expect(normalizeMarkerPhone("03718 99 562269")).toBeNull();
	});
});

describe("formatMarkerPhone", () => {
	it("formats Argentine and Paraguayan numbers readably", () => {
		expect(formatMarkerPhone("+5493718562269")).toBe("+54 9 3718 562269");
		expect(formatMarkerPhone("+543718562269")).toBe("+54 3718 562269");
		expect(formatMarkerPhone("+5491144556677")).toBe("+54 9 11 4455-6677");
		expect(formatMarkerPhone("+541144556677")).toBe("+54 11 4455-6677");
		expect(formatMarkerPhone("+595981123456")).toBe("+595 981 123456");
		expect(formatMarkerPhone("+5545999998888")).toBe("+5545999998888");
	});
});

describe("buildMarkerPhoneLinks", () => {
	it("builds tel and WhatsApp links, adding 9 for 12-digit Argentine numbers", () => {
		expect(buildMarkerPhoneLinks("3718 562269")).toEqual({
			display: "+54 3718 562269",
			telHref: "tel:+543718562269",
			whatsappHref: "https://wa.me/5493718562269",
		});
		expect(buildMarkerPhoneLinks("+54 9 3718 562269")).toEqual({
			display: "+54 9 3718 562269",
			telHref: "tel:+5493718562269",
			whatsappHref: "https://wa.me/5493718562269",
		});
		expect(buildMarkerPhoneLinks("+595 981 123456")).toEqual({
			display: "+595 981 123456",
			telHref: "tel:+595981123456",
			whatsappHref: "https://wa.me/595981123456",
		});
	});

	it("returns null for empty or invalid phone values", () => {
		expect(buildMarkerPhoneLinks(null)).toBeNull();
		expect(buildMarkerPhoneLinks("")).toBeNull();
		expect(buildMarkerPhoneLinks("invalid")).toBeNull();
	});
});
