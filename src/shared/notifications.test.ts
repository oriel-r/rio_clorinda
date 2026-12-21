import { describe, expect, it } from "vitest";
import type { HydrometryReading, HydrometryStationSnapshot } from "./hydrometry";
import {
	computeNextFollowUpAt,
	encodeBase64Url,
	formatHydrometryNotification,
	formatMarkerFollowUpNotification,
	formatMarkerFollowUpTag,
	HYDROMETRY_PUSH_TAG,
	isFloodStatusEscalation,
	isValidP256PublicKey,
	isValidPushAuthSecret,
	isValidPushEndpointUrl,
	isWithinMarkerFollowUpHours,
	MARKER_FOLLOW_UP_INTERVALS_MS,
	MAX_MARKER_FOLLOW_UPS,
	NOTIFICATION_FALLBACK_STATION_ID,
	NOTIFICATION_HERO_STATION_ID,
	pushNotificationPayloadSchema,
	SAT_FALLBACK_COOLDOWN_MS,
	selectNotificationHeroStation,
	shouldDispatchRiverNotification,
	upsertPushSubscriptionBodySchema,
} from "./notifications";

function buildReading(
	overrides: Partial<HydrometryReading> = {},
): HydrometryReading {
	return {
		levelMeters: 4.82,
		rawValue: 482,
		rawUnit: "cm",
		dailyDeltaMeters: 0.12,
		deltaPeriodHours: 24,
		qualityWarning: null,
		floodStatus: "normal",
		alertMarginMeters: 0.53,
		alertLevelMeters: 5.35,
		evacuationLevelMeters: 6.0,
		lowWaterLevelMeters: 1.4,
		observedAt: "2026-12-20T15:00:00.000Z",
		fetchedAt: "2026-12-20T15:05:00.000Z",
		timePrecision: "instant",
		...overrides,
	};
}

function buildStation(
	id: string,
	reading: HydrometryReading | null,
): HydrometryStationSnapshot {
	return {
		id,
		name: id,
		river: "paraguay",
		country: "AR",
		agency: "ina_alerta5",
		role: "reference",
		coordinates: [-57.65, -25.37],
		scaleSystem: "PNA_PORT_ZERO",
		isProxied: false,
		proxySourceStationId: null,
		proxyNote: null,
		reading,
		syncStatus: reading ? "ok" : "error",
		lastError: reading ? null : "unavailable",
	};
}

function makeValidP256PublicKey(): string {
	const bytes = new Uint8Array(65);
	bytes[0] = 0x04;
	bytes.fill(7, 1);
	return encodeBase64Url(bytes);
}

function makeValidAuthSecret(): string {
	const bytes = new Uint8Array(16);
	bytes.fill(9);
	return encodeBase64Url(bytes);
}

describe("push endpoint & key validation", () => {
	it("accepts standard public HTTPS push service endpoints", () => {
		expect(
			isValidPushEndpointUrl("https://fcm.googleapis.com/fcm/send/abc-123"),
		).toBe(true);
		expect(
			isValidPushEndpointUrl(
				"https://updates.push.services.mozilla.com/wpush/v2/token:443",
			),
		).toBe(true);
		expect(
			isValidPushEndpointUrl("https://web.push.apple.com/QABCD12345"),
		).toBe(true);
	});

	it("rejects non-HTTPS, local, credentialed, IP literal, and custom-port endpoints", () => {
		const rejected = [
			"",
			"http://fcm.googleapis.com/fcm/send/abc",
			"https://localhost/push",
			"https://push.localhost/abc",
			"https://service.local/abc",
			"https://metadata.internal/abc",
			"https://127.0.0.1/push",
			"https://[::1]/push",
			"https://intranet/push",
			"https://user:pass@fcm.googleapis.com/push",
			"https://fcm.googleapis.com:8443/push",
			"not-a-url",
		];
		for (const candidate of rejected) {
			expect(isValidPushEndpointUrl(candidate), candidate).toBe(false);
		}
	});

	it("validates P-256 uncompressed public keys and 16-byte auth secrets", () => {
		const validKey = makeValidP256PublicKey();
		const validAuth = makeValidAuthSecret();
		expect(isValidP256PublicKey(validKey)).toBe(true);
		expect(isValidPushAuthSecret(validAuth)).toBe(true);

		const wrongPrefix = new Uint8Array(65);
		wrongPrefix[0] = 0x02;
		expect(isValidP256PublicKey(encodeBase64Url(wrongPrefix))).toBe(false);
		expect(isValidP256PublicKey(encodeBase64Url(new Uint8Array(32)))).toBe(
			false,
		);
		expect(isValidPushAuthSecret(encodeBase64Url(new Uint8Array(15)))).toBe(
			false,
		);

		expect(
			upsertPushSubscriptionBodySchema.safeParse({
				endpoint: "https://fcm.googleapis.com/fcm/send/abc",
				expirationTime: null,
				keys: { p256dh: validKey, auth: validAuth },
				markerFollowUpsEnabled: false,
			}).success,
		).toBe(true);
	});
});

describe("selectNotificationHeroStation", () => {
	it("prefers canonical PNA station and falls back to SAT only when PNA has no reading", () => {
		const pnaReading = buildReading({ levelMeters: 4.82 });
		const satReading = buildReading({ levelMeters: 5.5 });

		expect(
			selectNotificationHeroStation([
				buildStation(NOTIFICATION_FALLBACK_STATION_ID, satReading),
				buildStation(NOTIFICATION_HERO_STATION_ID, pnaReading),
			]),
		).toEqual({
			stationId: NOTIFICATION_HERO_STATION_ID,
			isFallback: false,
			reading: pnaReading,
		});

		expect(
			selectNotificationHeroStation([
				buildStation(NOTIFICATION_FALLBACK_STATION_ID, satReading),
				buildStation(NOTIFICATION_HERO_STATION_ID, null),
			]),
		).toEqual({
			stationId: NOTIFICATION_FALLBACK_STATION_ID,
			isFallback: true,
			reading: satReading,
		});

		expect(
			selectNotificationHeroStation([
				buildStation(NOTIFICATION_FALLBACK_STATION_ID, null),
				buildStation(NOTIFICATION_HERO_STATION_ID, null),
			]),
		).toBeNull();
	});
});

describe("isFloodStatusEscalation", () => {
	it("detects escalation strictly from lower to higher alert severity", () => {
		expect(isFloodStatusEscalation(null, "alert")).toBe(false);
		expect(isFloodStatusEscalation("normal", "low")).toBe(false);
		expect(isFloodStatusEscalation("normal", "alert")).toBe(true);
		expect(isFloodStatusEscalation("alert", "evacuation")).toBe(true);
		expect(isFloodStatusEscalation("alert", "alert")).toBe(false);
		expect(isFloodStatusEscalation("evacuation", "alert")).toBe(false);
	});
});

describe("shouldDispatchRiverNotification", () => {
	const nowMs = Date.parse("2026-12-20T15:05:00.000Z");

	it("dispatches first real reading and suppresses suspicious_jump", () => {
		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_HERO_STATION_ID,
				isFallback: false,
				reading: buildReading(),
				previousState: null,
				nowMs,
			}),
		).toBe(true);

		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_HERO_STATION_ID,
				isFallback: false,
				reading: buildReading({ qualityWarning: "suspicious_jump" }),
				previousState: null,
				nowMs,
			}),
		).toBe(false);
	});

	it("suppresses unchanged or older observedAt for the same station", () => {
		const previousState = {
			stationId: NOTIFICATION_HERO_STATION_ID,
			observedAt: "2026-12-20T15:00:00.000Z",
			floodStatus: "normal" as const,
			dispatchedAt: "2026-12-20T15:01:00.000Z",
		};
		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_HERO_STATION_ID,
				isFallback: false,
				reading: buildReading({ observedAt: "2026-12-20T15:00:00.000Z" }),
				previousState,
				nowMs,
			}),
		).toBe(false);
		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_HERO_STATION_ID,
				isFallback: false,
				reading: buildReading({ observedAt: "2026-12-20T14:00:00.000Z" }),
				previousState,
				nowMs,
			}),
		).toBe(false);
		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_HERO_STATION_ID,
				isFallback: false,
				reading: buildReading({ observedAt: "2026-12-20T16:00:00.000Z" }),
				previousState,
				nowMs,
			}),
		).toBe(true);
	});

	it("applies a 3-hour cooldown on SAT fallback unless floodStatus escalates", () => {
		const dispatchedMs = nowMs - SAT_FALLBACK_COOLDOWN_MS + 60_000;
		const previousState = {
			stationId: NOTIFICATION_FALLBACK_STATION_ID,
			observedAt: "2026-12-20T13:00:00.000Z",
			floodStatus: "normal" as const,
			dispatchedAt: new Date(dispatchedMs).toISOString(),
		};

		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_FALLBACK_STATION_ID,
				isFallback: true,
				reading: buildReading({
					observedAt: "2026-12-20T15:00:00.000Z",
					floodStatus: "normal",
				}),
				previousState,
				nowMs,
			}),
		).toBe(false);

		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_FALLBACK_STATION_ID,
				isFallback: true,
				reading: buildReading({
					observedAt: "2026-12-20T15:00:00.000Z",
					floodStatus: "alert",
				}),
				previousState,
				nowMs,
			}),
		).toBe(true);

		expect(
			shouldDispatchRiverNotification({
				stationId: NOTIFICATION_FALLBACK_STATION_ID,
				isFallback: true,
				reading: buildReading({
					observedAt: "2026-12-20T15:00:00.000Z",
					floodStatus: "normal",
				}),
				previousState: {
					...previousState,
					dispatchedAt: new Date(
						nowMs - SAT_FALLBACK_COOLDOWN_MS,
					).toISOString(),
				},
				nowMs,
			}),
		).toBe(true);
	});
});

describe("formatHydrometryNotification", () => {
	it("formats canonical PNA reading in Spanish with Buenos Aires time", () => {
		const payload = formatHydrometryNotification({
			stationId: NOTIFICATION_HERO_STATION_ID,
			isFallback: false,
			reading: buildReading({
				levelMeters: 4.82,
				dailyDeltaMeters: 0.12,
				deltaPeriodHours: 24,
				floodStatus: "normal",
				observedAt: "2026-12-20T15:00:00.000Z",
			}),
		});
		expect(payload.title).toBe("Puerto Pilcomayo: 4.82 m");
		expect(payload.body).toContain("+0.12 m en 24 h");
		expect(payload.body).toContain("Normal");
		expect(payload.body).not.toContain("Escala SAT");
		expect(payload.body).toContain("12:00");
		expect(payload.tag).toBe(HYDROMETRY_PUSH_TAG);
		expect(payload.url).toBe("/?station=ina-puerto-pilcomayo-pna");
	});

	it("prefixes alert/evacuation and labels SAT fallback readings", () => {
		const payload = formatHydrometryNotification({
			stationId: NOTIFICATION_FALLBACK_STATION_ID,
			isFallback: true,
			reading: buildReading({
				levelMeters: 7.25,
				dailyDeltaMeters: -0.05,
				deltaPeriodHours: 6,
				floodStatus: "alert",
				observedAt: "2026-12-20T15:00:00.000Z",
			}),
		});
		expect(payload.title).toBe("Alerta · Puerto Pilcomayo: 7.25 m");
		expect(payload.body).toContain("-0.05 m cada 6 h");
		expect(payload.body).toContain("Alerta");
		expect(payload.body).toContain("Escala SAT");
		expect(payload.url).toBe("/?station=ina-puerto-pilcomayo-sat");
	});
});

describe("marker follow-up notifications", () => {
	const markerId = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60";

	it("formats RFC 8030-compatible Topic tags <= 32 URL-safe chars", () => {
		const tag = formatMarkerFollowUpTag(markerId);
		expect(tag.length).toBeLessThanOrEqual(32);
		expect(tag).toMatch(/^[A-Za-z0-9_-]+$/);
		expect(tag).toBe("mfu-7b8c0f6e5d2a4b7e9d0a1c2b");
	});

	it("enforces Buenos Aires active hours [09:00, 21:00) ART (UTC-3)", () => {
		expect(
			isWithinMarkerFollowUpHours(new Date("2026-12-20T11:59:59.000Z")),
		).toBe(false);
		expect(
			isWithinMarkerFollowUpHours(new Date("2026-12-20T12:00:00.000Z")),
		).toBe(true);
		expect(
			isWithinMarkerFollowUpHours(new Date("2026-12-20T23:59:59.000Z")),
		).toBe(true);
		expect(
			isWithinMarkerFollowUpHours(new Date("2026-12-21T00:00:00.000Z")),
		).toBe(false);
	});

	it("computes progressive 24h / +48h / +72h intervals and stops after max count", () => {
		const baseMs = Date.parse("2026-12-20T15:00:00.000Z");
		expect(computeNextFollowUpAt(baseMs, 0)).toBe(
			new Date(baseMs + MARKER_FOLLOW_UP_INTERVALS_MS[0]).toISOString(),
		);
		expect(computeNextFollowUpAt(baseMs, 1)).toBe(
			new Date(baseMs + MARKER_FOLLOW_UP_INTERVALS_MS[1]).toISOString(),
		);
		expect(computeNextFollowUpAt(baseMs, 2)).toBe(
			new Date(baseMs + MARKER_FOLLOW_UP_INTERVALS_MS[2]).toISOString(),
		);
		expect(computeNextFollowUpAt(baseMs, MAX_MARKER_FOLLOW_UPS)).toBeNull();
		expect(computeNextFollowUpAt(baseMs, -1)).toBeNull();
	});

	it("formats hazard and donation payloads and validates through the union schema", () => {
		const hazard = formatMarkerFollowUpNotification({
			markerId,
			markerType: "calle-inundada",
			description: "   Agua hasta la vereda en San Martín y Sarmiento, imposible pasar con auto  ",
			followUpNumber: 1,
		});
		expect(hazard.title).toBe("¿Ya se solucionó tu reporte?");
		expect(hazard.body).toContain("Calle inundada");
		expect(hazard.body).toContain("…");
		expect(hazard.url).toBe(`/?marker=${encodeURIComponent(markerId)}&followup=1`);
		expect(hazard.tag.length).toBeLessThanOrEqual(32);
		expect(pushNotificationPayloadSchema.safeParse(hazard).success).toBe(true);

		const donation = formatMarkerFollowUpNotification({
			markerId,
			markerType: "punto-de-donaciones",
			description: null,
			followUpNumber: 2,
		});
		expect(donation.title).toBe("¿Sigue activo tu punto de donaciones?");
		expect(donation.body).toBe(
			"Tocá para confirmar si sigue recibiendo donaciones.",
		);
		expect(pushNotificationPayloadSchema.safeParse(donation).success).toBe(true);
	});
});
