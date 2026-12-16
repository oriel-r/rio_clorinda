export type ActorActivityKind =
	| "marker_insert"
	| "marker_modify"
	| "station_status"
	| "media_presign";

export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const ACTIVITY_RETENTION_MS = 48 * HOUR_MS;
export const SESSION_RETENTION_MS = 30 * DAY_MS;
export const CAPTCHA_GRACE_MS = 30 * MINUTE_MS;

export interface FrictionThresholds {
	session10m: number;
	session1h: number;
	session24h: number;
	ip1h: number;
}

export interface HardLimits {
	session24h: number;
	ip24h: number;
}

export interface ActorRiskRule {
	friction: FrictionThresholds;
	hard: HardLimits;
}

/**
 * Friction asks for a human check; hard limits still apply during a captcha
 * grace period so a single verification cannot flood the map.
 */
export const REPORT_RISK_THRESHOLDS: Record<ActorActivityKind, ActorRiskRule> = {
	marker_insert: {
		friction: {
			session10m: 3,
			session1h: 8,
			session24h: 20,
			ip1h: 30,
		},
		hard: {
			session24h: 40,
			ip24h: 120,
		},
	},
	marker_modify: {
		friction: {
			session10m: 10,
			session1h: 30,
			session24h: 60,
			ip1h: 60,
		},
		hard: {
			session24h: 60,
			ip24h: 200,
		},
	},
	station_status: {
		friction: {
			session10m: 10,
			session1h: 30,
			session24h: 60,
			ip1h: 60,
		},
		hard: {
			session24h: 60,
			ip24h: 200,
		},
	},
	media_presign: {
		// Friction only starts at 20 presigned images per 24h session; the
		// smaller aliases cannot trigger before that window and the IP alias
		// defers to the hard IP cap.
		friction: {
			session10m: 20,
			session1h: 20,
			session24h: 20,
			ip1h: 150,
		},
		hard: {
			session24h: 60,
			ip24h: 150,
		},
	},
};

export interface ActorWindowCounts {
	session10m: number;
	session1h: number;
	session24h: number;
	ip1h: number;
	ip24h: number;
	oldestSession24h: number | null;
	oldestIp24h: number | null;
}

export type ReportDecision =
	| { action: "allow" }
	| { action: "captcha" }
	| { action: "limit"; retryAfterSeconds: number };

export interface ReportRiskInput {
	kind: ActorActivityKind;
	counts: ActorWindowCounts;
	captchaUntil?: number | null;
	now: number;
}

function retryAfterFor(oldest: number | null, now: number): number {
	if (oldest === null) {
		return HOUR_MS / 1000;
	}
	const remainingMs = oldest + DAY_MS - now;
	return Math.max(60, Math.ceil(remainingMs / 1000));
}

export function evaluateReportNeed(input: ReportRiskInput): ReportDecision {
	const rule = REPORT_RISK_THRESHOLDS[input.kind];
	const { counts, now } = input;

	const hardSessionExceeded = counts.session24h >= rule.hard.session24h;
	const hardIpExceeded = counts.ip24h >= rule.hard.ip24h;
	if (hardSessionExceeded || hardIpExceeded) {
		const retryAfterSeconds = Math.max(
			hardSessionExceeded
				? retryAfterFor(counts.oldestSession24h, now)
				: 0,
			hardIpExceeded ? retryAfterFor(counts.oldestIp24h, now) : 0,
		);
		return { action: "limit", retryAfterSeconds };
	}

	if (input.captchaUntil && input.captchaUntil > now) {
		return { action: "allow" };
	}

	const friction = rule.friction;
	if (
		counts.session10m >= friction.session10m ||
		counts.session1h >= friction.session1h ||
		counts.session24h >= friction.session24h ||
		counts.ip1h >= friction.ip1h
	) {
		return { action: "captcha" };
	}

	return { action: "allow" };
}
