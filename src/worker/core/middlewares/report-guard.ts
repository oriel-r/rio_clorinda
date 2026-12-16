import type { Context } from "hono";
import { defineMiddleware } from "hono/handler";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorResponse } from "../../../shared/api";
import type { ActorActivityKind } from "../report-risk";
import type { AppEnv } from "../types/env";

const RATE_LIMIT_RETRY_AFTER_SECONDS = 60;

function rateLimitedResponse(c: Context<AppEnv>): HTTPException {
	const res = c.json<ApiErrorResponse>(
		{
			error: "Demasiadas solicitudes. Esperá un momento e intentá de nuevo.",
			code: "rate_limited",
			retryAfterSeconds: RATE_LIMIT_RETRY_AFTER_SECONDS,
		},
		429,
	);
	res.headers.set("Retry-After", String(RATE_LIMIT_RETRY_AFTER_SECONDS));
	return new HTTPException(429, { res });
}

/**
 * Edge burst limiter backed by the Workers rate-limiting binding. Keys are
 * the anonymous session hash or the hashed IP, never raw identifiers.
 */
export function cfRateLimit(kind: "actor" | "ip") {
	return defineMiddleware<AppEnv>(async (c, next) => {
		const limiter =
			kind === "actor" ? c.env.ACTOR_WRITE_LIMITER : c.env.IP_WRITE_LIMITER;
		if (!limiter) {
			await next();
			return;
		}
		const actor = c.get("actor");
		const key =
			kind === "actor"
				? `s:${actor.sessionHash}`
				: actor.ipHash
					? `ip:${actor.ipHash}`
					: null;
		if (!key) {
			await next();
			return;
		}
		const { success } = await limiter.limit({ key });
		if (!success) {
			throw rateLimitedResponse(c);
		}
		await next();
	});
}

export async function assertActorAllowed(
	c: Context<AppEnv>,
	kind: ActorActivityKind,
): Promise<void> {
	const decision = await c
		.get("services")
		.actor.evaluate(kind, c.get("actor"));
	if (decision.action === "captcha") {
		throw new HTTPException(403, {
			res: c.json<ApiErrorResponse>(
				{
					error:
						"Necesitamos verificar que sos una persona para seguir publicando.",
					code: "captcha_required",
				},
				403,
			),
		});
	}
	if (decision.action === "limit") {
		const res = c.json<ApiErrorResponse>(
			{
				error:
					"Alcanzaste el límite de publicaciones por hoy. Probá más tarde.",
				code: "limit_reached",
				retryAfterSeconds: decision.retryAfterSeconds,
			},
			429,
		);
		res.headers.set("Retry-After", String(decision.retryAfterSeconds));
		throw new HTTPException(429, { res });
	}
}

export function enforceActorGuard(kind: ActorActivityKind) {
	return defineMiddleware<AppEnv>(async (c, next) => {
		await assertActorAllowed(c, kind);
		await next();
	});
}

export async function recordActorActivity(
	c: Context<AppEnv>,
	kind: ActorActivityKind,
	amount = 1,
): Promise<void> {
	await c
		.get("services")
		.actor.recordActivity(kind, c.get("actor"), amount);
}
