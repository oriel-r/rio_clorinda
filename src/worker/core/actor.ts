import { createActorRepository } from "../modules/actors/actor.repository";
import { createLogger } from "../platform/cloudflare/logger";
import type { Database } from "../platform/cloudflare/db";
import { createTurnstileVerifier } from "../platform/cloudflare/turnstile";
import {
	CAPTCHA_GRACE_MS,
	evaluateReportNeed,
	type ActorActivityKind,
	type ReportDecision,
} from "./report-risk";
import type { ActorContext } from "./types/env";

const actorLogger = createLogger(["api", "actor-risk"]);
let warnedMissingTurnstileSecret = false;

export interface ActorModuleOptions {
	db: Database;
	turnstileSecretKey?: string;
	now?: () => number;
}

export interface ActorModule {
	readonly turnstileConfigured: boolean;
	evaluate(
		kind: ActorActivityKind,
		actor: ActorContext,
	): Promise<ReportDecision>;
	recordActivity(
		kind: ActorActivityKind,
		actor: ActorContext,
		amount?: number,
	): Promise<void>;
	grantCaptcha(actor: ActorContext): Promise<number>;
	verifyHuman(
		token: string,
		options?: { remoteIp?: string | null; expectedHostname?: string | null },
	): Promise<"verified" | "rejected">;
	cleanup(): Promise<void>;
}

export function createActorModule(options: ActorModuleOptions): ActorModule {
	const repository = createActorRepository(options.db);
	const now = options.now ?? (() => Date.now());
	const verifier = createTurnstileVerifier(options.turnstileSecretKey, {
		expectedAction: "report-marker",
	});
	const turnstileConfigured = Boolean(options.turnstileSecretKey);

	return {
		turnstileConfigured,
		async evaluate(kind, actor) {
			try {
				const at = now();
				const [sessionState, counts] = await Promise.all([
					repository.getSessionState(actor.sessionHash),
					repository.getWindowCounts({
						kind,
						sessionHash: actor.sessionHash,
						ipHash: actor.ipHash,
						now: at,
					}),
				]);
				return evaluateReportNeed({
					kind,
					counts,
					captchaUntil: sessionState?.captchaUntil ?? null,
					now: at,
				});
			} catch (cause) {
				actorLogger.warn("Actor risk evaluation failed; allowing write", {
					kind,
					sessionHashPrefix: actor.sessionHash.slice(0, 8),
					error: cause instanceof Error ? cause.message : String(cause),
				});
				return { action: "allow" };
			}
		},
		async recordActivity(kind, actor, amount = 1) {
			try {
				await repository.recordActivity({
					sessionHash: actor.sessionHash,
					ipHash: actor.ipHash,
					kind,
					amount,
					firstSeenAt: actor.issuedAtMs,
					now: now(),
				});
			} catch (cause) {
				actorLogger.warn("Failed to record actor activity in D1", {
					kind,
					sessionHashPrefix: actor.sessionHash.slice(0, 8),
					error: cause instanceof Error ? cause.message : String(cause),
				});
			}
		},
		async grantCaptcha(actor) {
			const at = now();
			const captchaUntil = at + CAPTCHA_GRACE_MS;
			try {
				await repository.grantCaptcha({
					sessionHash: actor.sessionHash,
					firstSeenAt: actor.issuedAtMs,
					captchaUntil,
					now: at,
				});
			} catch (cause) {
				actorLogger.warn("Failed to persist captcha grace in D1", {
					sessionHashPrefix: actor.sessionHash.slice(0, 8),
					error: cause instanceof Error ? cause.message : String(cause),
				});
			}
			return captchaUntil;
		},
		async verifyHuman(token, verifyOptions = {}) {
			if (!turnstileConfigured) {
				if (!warnedMissingTurnstileSecret) {
					warnedMissingTurnstileSecret = true;
					actorLogger.warn(
						"TURNSTILE_SECRET_KEY is not configured; human verification is degraded",
					);
				}
				return "verified";
			}
			const result = await verifier.verify(token, verifyOptions);
			if (result === "unavailable") {
				actorLogger.warn(
					"Turnstile siteverify unavailable; failing open for human verification",
				);
				return "verified";
			}
			return result;
		},
		async cleanup() {
			try {
				await repository.cleanup(now());
			} catch (cause) {
				actorLogger.warn("Failed to clean up actor activity", {
					error: cause instanceof Error ? cause.message : String(cause),
				});
			}
		},
	};
}
