import { describe, expect, it } from "vitest";
import {
	DAY_MS,
	HOUR_MS,
	MINUTE_MS,
	REPORT_RISK_THRESHOLDS,
	type ActorWindowCounts,
	type ReportRiskInput,
} from "./report-risk";
import { evaluateReportNeed } from "./report-risk";

const NOW = 1_800_000_000_000;

function counts(overrides: Partial<ActorWindowCounts> = {}): ActorWindowCounts {
	return {
		session10m: 0,
		session1h: 0,
		session24h: 0,
		ip1h: 0,
		ip24h: 0,
		oldestSession24h: null,
		oldestIp24h: null,
		...overrides,
	};
}

function evaluate(
	overrides: Partial<ReportRiskInput> = {},
): ReturnType<typeof evaluateReportNeed> {
	return evaluateReportNeed({
		kind: "marker_insert",
		counts: counts(),
		captchaUntil: null,
		now: NOW,
		...overrides,
	});
}

describe("evaluateReportNeed", () => {
	it("allows a first-time reporter", () => {
		expect(evaluate()).toEqual({ action: "allow" });
	});

	it("asks for a human check at each friction threshold", () => {
		const rule = REPORT_RISK_THRESHOLDS.marker_insert;
		expect(
			evaluate({
				counts: counts({ session10m: rule.friction.session10m }),
			}),
		).toEqual({ action: "captcha" });
		expect(
			evaluate({
				counts: counts({ session1h: rule.friction.session1h }),
			}),
		).toEqual({ action: "captcha" });
		expect(
			evaluate({
				counts: counts({ session24h: rule.friction.session24h }),
			}),
		).toEqual({ action: "captcha" });
		expect(
			evaluate({
				counts: counts({ ip1h: rule.friction.ip1h }),
			}),
		).toEqual({ action: "captcha" });
	});

	it("allows just below friction thresholds", () => {
		const rule = REPORT_RISK_THRESHOLDS.marker_insert;
		expect(
			evaluate({
				counts: counts({
					session10m: rule.friction.session10m - 1,
					session1h: rule.friction.session1h - 1,
					session24h: rule.friction.session24h - 1,
					ip1h: rule.friction.ip1h - 1,
				}),
			}),
		).toEqual({ action: "allow" });
	});

	it("allows while a previous human check is still in grace", () => {
		expect(
			evaluate({
				counts: counts({
					session10m: 99,
					session1h: 99,
					session24h: 20,
					ip1h: 500,
				}),
				captchaUntil: NOW + 60_000,
			}),
		).toEqual({ action: "allow" });
	});

	it("asks again once the grace period expires", () => {
		expect(
			evaluate({
				counts: counts({ session10m: 3 }),
				captchaUntil: NOW - 1,
			}),
		).toEqual({ action: "captcha" });
	});

	it("does not let captcha grace bypass hard session limits", () => {
		const rule = REPORT_RISK_THRESHOLDS.marker_insert;
		const decision = evaluate({
			counts: counts({
				session24h: rule.hard.session24h,
				oldestSession24h: NOW - 2 * HOUR_MS,
			}),
			captchaUntil: NOW + 60_000,
		});
		expect(decision).toEqual({
			action: "limit",
			retryAfterSeconds: (DAY_MS - 2 * HOUR_MS) / 1000,
		});
	});

	it("does not let captcha grace bypass hard IP limits", () => {
		const rule = REPORT_RISK_THRESHOLDS.marker_insert;
		const decision = evaluate({
			counts: counts({
				ip24h: rule.hard.ip24h,
				oldestIp24h: NOW - DAY_MS + 5 * MINUTE_MS,
			}),
			captchaUntil: NOW + 60_000,
		});
		expect(decision).toEqual({
			action: "limit",
			retryAfterSeconds: 5 * 60,
		});
	});

	it("uses the longest wait when both hard limits are reached", () => {
		const rule = REPORT_RISK_THRESHOLDS.marker_insert;
		const decision = evaluate({
			counts: counts({
				session24h: rule.hard.session24h,
				oldestSession24h: NOW - DAY_MS + 60_000,
				ip24h: rule.hard.ip24h,
				oldestIp24h: NOW - DAY_MS + 30 * MINUTE_MS,
			}),
		});
		expect(decision).toEqual({
			action: "limit",
			retryAfterSeconds: 30 * 60,
		});
	});

	it("enforces default retry fallback and minimum 60 seconds", () => {
		const rule = REPORT_RISK_THRESHOLDS.marker_insert;
		expect(
			evaluate({
				counts: counts({ session24h: rule.hard.session24h }),
			}),
		).toEqual({ action: "limit", retryAfterSeconds: HOUR_MS / 1000 });
		expect(
			evaluate({
				counts: counts({
					session24h: rule.hard.session24h,
					oldestSession24h: NOW - DAY_MS + 1,
				}),
			}),
		).toEqual({ action: "limit", retryAfterSeconds: 60 });
	});

	it("applies kind-specific thresholds", () => {
		expect(
			evaluate({
				kind: "marker_modify",
				counts: counts({ session10m: 3 }),
			}),
		).toEqual({ action: "allow" });
		expect(
			evaluate({
				kind: "marker_modify",
				counts: counts({
					session10m: REPORT_RISK_THRESHOLDS.marker_modify.friction.session10m,
				}),
			}),
		).toEqual({ action: "captcha" });
		expect(
			evaluate({
				kind: "media_presign",
				counts: counts({
					session24h: REPORT_RISK_THRESHOLDS.media_presign.friction.session24h,
				}),
			}),
		).toEqual({ action: "captcha" });
		expect(
			evaluate({
				kind: "media_presign",
				counts: counts({
					session24h: REPORT_RISK_THRESHOLDS.media_presign.hard.session24h,
				}),
			}),
		).toEqual({ action: "limit", retryAfterSeconds: HOUR_MS / 1000 });
	});

	it("does not add a 24h friction step below marker modify or station status hard caps", () => {
		for (const kind of ["marker_modify", "station_status"] as const) {
			const rule = REPORT_RISK_THRESHOLDS[kind];
			expect(
				evaluate({
					kind,
					counts: counts({ session24h: rule.hard.session24h - 1 }),
				}),
			).toEqual({ action: "allow" });
			expect(
				evaluate({
					kind,
					counts: counts({
						session24h: rule.hard.session24h,
						oldestSession24h: NOW - HOUR_MS,
					}),
				}),
			).toEqual({ action: "limit", retryAfterSeconds: (DAY_MS - HOUR_MS) / 1000 });
		}
	});

	it("keeps media presign friction at 20 images per 24h session", () => {
		expect(
			evaluate({
				kind: "media_presign",
				counts: counts({ session10m: 10, session1h: 19, session24h: 19 }),
			}),
		).toEqual({ action: "allow" });
		expect(
			evaluate({
				kind: "media_presign",
				counts: counts({ session10m: 10, session1h: 19, session24h: 20 }),
			}),
		).toEqual({ action: "captcha" });
		expect(
			evaluate({
				kind: "media_presign",
				counts: counts({ ip1h: 60, session24h: 5 }),
			}),
		).toEqual({ action: "allow" });
		expect(
			evaluate({
				kind: "media_presign",
				counts: counts({ ip24h: 150 }),
			}),
		).toEqual({ action: "limit", retryAfterSeconds: HOUR_MS / 1000 });
	});
});
