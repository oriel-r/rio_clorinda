import { z } from "zod";
import {
	type FloodStatus,
	floodStatusSchema,
	type HydrometryReading,
	type HydrometryStationSnapshot,
	isoUtcDatetimeSchema,
	type TimePrecision,
	timePrecisionSchema,
} from "./hydrometry";

export const NOTIFICATION_HERO_STATION_ID = "ina-puerto-pilcomayo-pna" as const;
export const NOTIFICATION_FALLBACK_STATION_ID =
	"ina-puerto-pilcomayo-sat" as const;
export const HYDROMETRY_PUSH_TAG = "hydrometry-puerto-pilcomayo" as const;
export const HYDROMETRY_DISPATCH_STATE_KEY =
	"hydrometry:puerto-pilcomayo" as const;
export const SAT_FALLBACK_COOLDOWN_MS = 3 * 60 * 60 * 1000;
export const PUSH_ENDPOINT_MAX_LENGTH = 2048;

const IPV4_LITERAL_PATTERN = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+={0,2}$/;

const METERS_FORMATTER = new Intl.NumberFormat("en-US", {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

const SHORT_DAY_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	day: "numeric",
	month: "short",
	timeZone: "America/Argentina/Buenos_Aires",
});

const SHORT_TIME_FORMATTER = new Intl.DateTimeFormat("es-AR", {
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
	timeZone: "America/Argentina/Buenos_Aires",
});

const FLOOD_STATUS_LABELS: Record<FloodStatus, string> = {
	normal: "Normal",
	low: "Aguas bajas",
	alert: "Alerta",
	evacuation: "Evacuación",
	unknown: "Sin datos",
};

const FLOOD_SEVERITY_RANK: Record<FloodStatus, number> = {
	unknown: 0,
	low: 0,
	normal: 0,
	alert: 1,
	evacuation: 2,
};

function normalizeZero(value: number): number {
	return Object.is(value, -0) ? 0 : value;
}

export function decodeBase64Url(value: string): Uint8Array | null {
	if (!value || !BASE64URL_PATTERN.test(value)) {
		return null;
	}
	const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
	const padding = (4 - (normalized.length % 4)) % 4;
	const padded = normalized + "=".repeat(padding);
	try {
		const binary = atob(padded);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes;
	} catch {
		return null;
	}
}

export function encodeBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function isValidP256PublicKey(value: string): boolean {
	const bytes = decodeBase64Url(value);
	return bytes !== null && bytes.length === 65 && bytes[0] === 0x04;
}

export function isValidPushAuthSecret(value: string): boolean {
	const bytes = decodeBase64Url(value);
	return bytes !== null && bytes.length === 16;
}

export function isValidPushEndpointUrl(raw: string): boolean {
	if (raw.length === 0 || raw.length > PUSH_ENDPOINT_MAX_LENGTH) {
		return false;
	}
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return false;
	}
	if (url.protocol !== "https:") {
		return false;
	}
	if (url.username !== "" || url.password !== "") {
		return false;
	}
	if (url.port !== "" && url.port !== "443") {
		return false;
	}
	const hostname = url.hostname.toLowerCase();
	if (!hostname || !hostname.includes(".")) {
		return false;
	}
	if (hostname.startsWith("[") || hostname.endsWith("]")) {
		return false;
	}
	if (IPV4_LITERAL_PATTERN.test(hostname)) {
		return false;
	}
	if (
		hostname === "localhost" ||
		hostname.endsWith(".localhost") ||
		hostname.endsWith(".local") ||
		hostname.endsWith(".internal")
	) {
		return false;
	}
	return true;
}

export const pushConfigResponseSchema = z.strictObject({
	enabled: z.boolean(),
	vapidPublicKey: z.string().min(1).nullable(),
});
export type PushConfigResponse = z.infer<typeof pushConfigResponseSchema>;

export const pushSubscriptionKeysSchema = z.strictObject({
	p256dh: z
		.string()
		.min(1)
		.max(256)
		.refine(isValidP256PublicKey, {
			message: "Invalid P-256 public key for Web Push subscription",
		}),
	auth: z
		.string()
		.min(1)
		.max(64)
		.refine(isValidPushAuthSecret, {
			message: "Invalid auth secret for Web Push subscription",
		}),
});
export type PushSubscriptionKeys = z.infer<typeof pushSubscriptionKeysSchema>;

export const upsertPushSubscriptionBodySchema = z.strictObject({
	endpoint: z
		.string()
		.min(1)
		.max(PUSH_ENDPOINT_MAX_LENGTH)
		.refine(isValidPushEndpointUrl, {
			message: "Push endpoint must be a valid public HTTPS URL",
		}),
	expirationTime: z.number().finite().nullable().optional(),
	keys: pushSubscriptionKeysSchema,
});
export type UpsertPushSubscriptionBody = z.infer<
	typeof upsertPushSubscriptionBodySchema
>;

export const deletePushSubscriptionBodySchema = z.strictObject({
	endpoint: z
		.string()
		.min(1)
		.max(PUSH_ENDPOINT_MAX_LENGTH)
		.refine((raw) => {
			try {
				new URL(raw);
				return true;
			} catch {
				return false;
			}
		}, {
			message: "Push endpoint must be a valid URL",
		}),
});
export type DeletePushSubscriptionBody = z.infer<
	typeof deletePushSubscriptionBodySchema
>;

export const pushSubscriptionResponseSchema = z.strictObject({
	subscribed: z.literal(true),
	updatedAt: isoUtcDatetimeSchema,
});
export type PushSubscriptionResponse = z.infer<
	typeof pushSubscriptionResponseSchema
>;

export const hydrometryNotificationPayloadSchema = z.strictObject({
	type: z.literal("hydrometry-reading"),
	stationId: z.string().min(1),
	stationName: z.string().min(1),
	isFallback: z.boolean(),
	levelMeters: z.number().finite(),
	dailyDeltaMeters: z.number().finite().nullable(),
	deltaPeriodHours: z.number().int().positive().nullable(),
	floodStatus: floodStatusSchema,
	observedAt: isoUtcDatetimeSchema,
	timePrecision: timePrecisionSchema,
	title: z.string().min(1),
	body: z.string().min(1),
	tag: z.string().min(1),
	url: z.string().min(1),
});
export type HydrometryNotificationPayload = z.infer<
	typeof hydrometryNotificationPayloadSchema
>;

export interface NotificationDispatchState {
	stationId: string;
	observedAt: string;
	floodStatus: FloodStatus;
	dispatchedAt: string;
}

export interface SelectedNotificationHeroStation {
	stationId: string;
	isFallback: boolean;
	reading: HydrometryReading;
}

export function selectNotificationHeroStation(
	stations: readonly HydrometryStationSnapshot[],
): SelectedNotificationHeroStation | null {
	const canonical = stations.find(
		(station) => station.id === NOTIFICATION_HERO_STATION_ID,
	);
	if (canonical?.reading != null) {
		return {
			stationId: canonical.id,
			isFallback: false,
			reading: canonical.reading,
		};
	}

	const fallback = stations.find(
		(station) => station.id === NOTIFICATION_FALLBACK_STATION_ID,
	);
	if (fallback?.reading != null) {
		return {
			stationId: fallback.id,
			isFallback: true,
			reading: fallback.reading,
		};
	}

	return null;
}

export function isFloodStatusEscalation(
	previous: FloodStatus | null,
	next: FloodStatus,
): boolean {
	if (previous === null) {
		return false;
	}
	return FLOOD_SEVERITY_RANK[next] > FLOOD_SEVERITY_RANK[previous];
}

export interface ShouldDispatchRiverNotificationInput {
	stationId: string;
	isFallback: boolean;
	reading: Pick<
		HydrometryReading,
		"observedAt" | "floodStatus" | "qualityWarning"
	>;
	previousState: NotificationDispatchState | null;
	nowMs: number;
}

export function shouldDispatchRiverNotification(
	input: ShouldDispatchRiverNotificationInput,
): boolean {
	if (input.reading.qualityWarning === "suspicious_jump") {
		return false;
	}

	const readingObservedMs = Date.parse(input.reading.observedAt);
	if (!Number.isFinite(readingObservedMs)) {
		return false;
	}

	const previous = input.previousState;
	if (previous !== null && previous.stationId === input.stationId) {
		const previousObservedMs = Date.parse(previous.observedAt);
		if (
			Number.isFinite(previousObservedMs) &&
			readingObservedMs <= previousObservedMs
		) {
			return false;
		}
	}

	if (input.isFallback && previous !== null) {
		const previousDispatchedMs = Date.parse(previous.dispatchedAt);
		const withinCooldown =
			Number.isFinite(previousDispatchedMs) &&
			input.nowMs - previousDispatchedMs < SAT_FALLBACK_COOLDOWN_MS;
		if (
			withinCooldown &&
			!isFloodStatusEscalation(previous.floodStatus, input.reading.floodStatus)
		) {
			return false;
		}
	}

	return true;
}

function formatSignedDeltaMeters(deltaMeters: number): string {
	const normalized = normalizeZero(deltaMeters);
	const sign = normalized > 0 ? "+" : normalized < 0 ? "-" : "";
	return `${sign}${METERS_FORMATTER.format(Math.abs(normalized))} m`;
}

function formatShortObservedAt(
	observedAt: string,
	timePrecision: TimePrecision,
): string {
	const parsed = new Date(observedAt);
	if (Number.isNaN(parsed.getTime())) {
		return observedAt;
	}
	const day = SHORT_DAY_FORMATTER.format(parsed).replace(/\.$/, "").trim();
	if (timePrecision === "day") {
		return day;
	}
	return `${day} · ${SHORT_TIME_FORMATTER.format(parsed)}`;
}

export interface FormatHydrometryNotificationInput {
	stationId: string;
	isFallback: boolean;
	reading: Pick<
		HydrometryReading,
		| "levelMeters"
		| "dailyDeltaMeters"
		| "deltaPeriodHours"
		| "floodStatus"
		| "observedAt"
		| "timePrecision"
	>;
}

export function formatHydrometryNotification(
	input: FormatHydrometryNotificationInput,
): HydrometryNotificationPayload {
	const stationName = input.isFallback
		? "Puerto Pilcomayo · SAT"
		: "Puerto Pilcomayo · PNA";
	const levelText = `${METERS_FORMATTER.format(normalizeZero(input.reading.levelMeters))} m`;
	const statusLabel = FLOOD_STATUS_LABELS[input.reading.floodStatus];
	const titlePrefix =
		input.reading.floodStatus === "evacuation"
			? "Evacuación · "
			: input.reading.floodStatus === "alert"
				? "Alerta · "
				: "";
	const title = `${titlePrefix}Puerto Pilcomayo: ${levelText}`;

	const deltaPeriodHours =
		typeof input.reading.deltaPeriodHours === "number" &&
		Number.isInteger(input.reading.deltaPeriodHours) &&
		input.reading.deltaPeriodHours > 0
			? input.reading.deltaPeriodHours
			: null;

	const parts: string[] = [];
	if (
		typeof input.reading.dailyDeltaMeters === "number" &&
		Number.isFinite(input.reading.dailyDeltaMeters)
	) {
		const hours = deltaPeriodHours ?? 24;
		const periodText = hours === 24 ? "en 24 h" : `cada ${hours} h`;
		parts.push(
			`${formatSignedDeltaMeters(input.reading.dailyDeltaMeters)} ${periodText}`,
		);
	}
	if (input.reading.floodStatus !== "unknown") {
		parts.push(statusLabel);
	}
	if (input.isFallback) {
		parts.push("Escala SAT");
	}
	parts.push(
		formatShortObservedAt(input.reading.observedAt, input.reading.timePrecision),
	);

	return hydrometryNotificationPayloadSchema.parse({
		type: "hydrometry-reading",
		stationId: input.stationId,
		stationName,
		isFallback: input.isFallback,
		levelMeters: input.reading.levelMeters,
		dailyDeltaMeters: input.reading.dailyDeltaMeters,
		deltaPeriodHours,
		floodStatus: input.reading.floodStatus,
		observedAt: input.reading.observedAt,
		timePrecision: input.reading.timePrecision,
		title,
		body: parts.join(" · "),
		tag: HYDROMETRY_PUSH_TAG,
		url: `/?station=${encodeURIComponent(input.stationId)}`,
	});
}
