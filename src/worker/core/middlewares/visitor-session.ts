import { getSignedCookie, setSignedCookie } from "hono/cookie";
import { defineMiddleware } from "hono/handler";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import { createLogger } from "../../platform/cloudflare/logger";
import type { AppEnv } from "../types/env";

export const VISITOR_COOKIE_NAME = "clorinda_visitor";
const COOKIE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;
const COOKIE_MAX_AGE_MS = COOKIE_MAX_AGE_SECONDS * 1000;
const MAX_FUTURE_SKEW_MS = 60_000;
const MIN_SECRET_LENGTH = 32;

const sessionLogger = createLogger(["api", "visitor-session"]);
let warnedMissingSecret = false;
let warnedShortSecret = false;

async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(value),
	);
	return [...new Uint8Array(digest)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

async function hmacSha256Hex(secret: string, value: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(value),
	);
	return [...new Uint8Array(signature)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

/**
 * Normalizes a client IP for counting purposes. IPv6 addresses collapse to
 * their /64 network so one subscriber cannot rotate through a /64 to evade
 * per-IP counters. Returns null for anything unparseable.
 */
export function normalizeIpForHash(rawIp: string): string | null {
	const ip = rawIp.split(",")[0]?.trim().toLowerCase() ?? "";
	if (!ip) {
		return null;
	}
	const mapped = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
	if (mapped.includes(".")) {
		const octets = mapped.split(".");
		if (
			octets.length !== 4 ||
			octets.some((octet) => !/^\d{1,3}$/.test(octet) || Number(octet) > 255)
		) {
			return null;
		}
		return octets.map(Number).join(".");
	}
	if (!mapped.includes(":")) {
		return null;
	}
	const parts = mapped.split("::");
	if (parts.length > 2) {
		return null;
	}
	const [leftRaw, rightRaw] = parts;
	const left = leftRaw ? leftRaw.split(":") : [];
	const right = rightRaw ? rightRaw.split(":") : [];
	const missing = 8 - left.length - right.length;
	if (missing < 0 || (parts.length === 1 && missing !== 0)) {
		return null;
	}
	const groups = [...left, ...Array(missing).fill("0"), ...right];
	if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) {
		return null;
	}
	return `${groups
		.slice(0, 4)
		.map((group) => parseInt(group, 16))
		.join(":")}::/64`;
}

function parseVisitorCookieValue(value: string): { uuid: string; issuedAtMs: number } | null {
	const separator = value.lastIndexOf(".");
	if (separator <= 0) {
		return null;
	}
	const uuid = value.slice(0, separator);
	const issuedAtMs = Number(value.slice(separator + 1));
	if (
		!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uuid) ||
		!Number.isFinite(issuedAtMs) ||
		issuedAtMs <= 0
	) {
		return null;
	}
	return { uuid: uuid.toLowerCase(), issuedAtMs };
}

function isCookieFresh(issuedAtMs: number, now: number): boolean {
	const age = now - issuedAtMs;
	return age >= -MAX_FUTURE_SKEW_MS && age <= COOKIE_MAX_AGE_MS;
}

/**
 * Issues (once) a signed anonymous visitor cookie and exposes hash-only
 * actor identity for the request. Signing and IP hashing share
 * SESSION_SECRET; without it the app keeps working with ephemeral actors.
 */
export const visitorSessionMiddleware = defineMiddleware<AppEnv>(
	async (c, next) => {
		const secret = c.env.SESSION_SECRET;
		if (!secret && !warnedMissingSecret) {
			warnedMissingSecret = true;
			sessionLogger.error(
				"SESSION_SECRET is not configured; visitor cookies and IP counters are disabled",
			);
		}
		if (secret && secret.length < MIN_SECRET_LENGTH && !warnedShortSecret) {
			warnedShortSecret = true;
			sessionLogger.warn(
				"SESSION_SECRET is shorter than 32 characters; use a stronger secret",
			);
		}

		if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
			const origin = c.req.header("origin");
			if (origin) {
				let originHost: string | undefined;
				try {
					originHost = new URL(origin).host;
				} catch {
					originHost = undefined;
				}
				if (originHost && originHost !== new URL(c.req.url).host) {
					throw new HTTPException(403, {
						res: c.json<ApiErrorResponse>({ error: "Forbidden" }, 403),
					});
				}
			}
		}

		const rawIp = c.req.header("cf-connecting-ip");
		const normalizedIp = rawIp ? normalizeIpForHash(rawIp) : null;
		const ipHash =
			secret && normalizedIp
				? await hmacSha256Hex(secret, `ip:${normalizedIp}`)
				: null;

		const signedValue = secret
			? await getSignedCookie(c, secret, VISITOR_COOKIE_NAME)
			: undefined;
		const parsed =
			typeof signedValue === "string"
				? parseVisitorCookieValue(signedValue)
				: null;
		const now = Date.now();

		if (parsed && isCookieFresh(parsed.issuedAtMs, now)) {
			c.set("actor", {
				sessionHash: await sha256Hex(parsed.uuid),
				issuedAtMs: parsed.issuedAtMs,
				ipHash,
			});
			await next();
			return;
		}

		const uuid = crypto.randomUUID();
		const issuedAtMs = now;
		c.set("actor", {
			sessionHash: await sha256Hex(secret ? uuid : `ephemeral:${uuid}`),
			issuedAtMs,
			ipHash,
		});
		if (secret) {
			await setSignedCookie(
				c,
				VISITOR_COOKIE_NAME,
				`${uuid}.${issuedAtMs}`,
				secret,
				{
					httpOnly: true,
					secure: true,
					sameSite: "Lax",
					path: "/",
					maxAge: COOKIE_MAX_AGE_SECONDS,
				},
			);
		}
		await next();
	},
);
